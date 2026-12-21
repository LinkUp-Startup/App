using System.Net;
using System.Net.Http.Json;
using LinkUp.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;
using static LinkUp.Api.Tests.GroupTestApi;

namespace LinkUp.Api.Tests;

/// <summary>Changing plans is free once, then premium (#362).</summary>
public sealed class PlanTweakLimitTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private static object Request(string? tweak = "cheaper", int? tweaksUsed = null) => new
    {
        preferences = new
        {
            budgetPerPerson = 30,
            groupSize = 2,
            activities = new[] { "drinks" },
            startTime = "2026-10-30T20:00:00Z",
            endTime = "2026-10-31T02:00:00Z",
            maxDistanceKm = 3,
            transport = new[] { "walking" },
        },
        tweak,
        tweaksUsed,
    };

    private static async Task AssertTweakLimitAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        var problem = await JsonAsync(response, expected);
        Assert.Equal("premium_required", problem.GetProperty("code").GetString());
        Assert.Equal("plan_tweak", problem.GetProperty("feature").GetString());
        Assert.Equal("Changing plans again is a premium feature.", problem.GetProperty("title").GetString());
    }

    [Theory]
    [InlineData(null)]
    [InlineData(0)]
    public async Task The_first_change_is_free_for_a_guest(int? tweaksUsed)
    {
        using var anonymous = factory.CreateClient();

        var response = await anonymous.PostAsJsonAsync("/api/plans/generate", Request(tweaksUsed: tweaksUsed));

        await JsonAsync(response);
    }

    [Fact]
    public async Task The_first_change_is_free_for_a_free_account()
    {
        var free = await NewAccountAsync(factory);

        await JsonAsync(await free.Client.PostAsJsonAsync("/api/plans/generate", Request(tweaksUsed: 0)));
    }

    [Fact]
    public async Task Changing_the_plans_again_asks_a_guest_to_log_in_with_premium()
    {
        using var anonymous = factory.CreateClient();

        var response = await anonymous.PostAsJsonAsync("/api/plans/generate", Request(tweaksUsed: 1));

        await AssertTweakLimitAsync(response, HttpStatusCode.Unauthorized);
    }

    [Theory]
    [InlineData("lessWalking")]
    [InlineData("cheaper")]
    [InlineData("different")]
    public async Task Changing_the_plans_again_is_premium_whatever_the_change(string tweak)
    {
        var free = await NewAccountAsync(factory);

        var response = await free.Client.PostAsJsonAsync("/api/plans/generate", Request(tweak, tweaksUsed: 1));

        await AssertTweakLimitAsync(response, HttpStatusCode.Forbidden);
        var problem = await JsonAsync(response, HttpStatusCode.Forbidden);
        Assert.Contains("once", problem.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task A_premium_account_can_keep_changing_its_plans()
    {
        var account = await NewAccountAsync(factory);
        await factory.WithDbAsync(async db =>
        {
            (await db.Users.SingleAsync(u => u.Id == account.Id)).PremiumUntil = DateTimeOffset.UtcNow.AddDays(30);
            return await db.SaveChangesAsync();
        });

        await JsonAsync(await account.Client.PostAsJsonAsync("/api/plans/generate", Request(tweaksUsed: 5)));
    }

    [Fact]
    public async Task Plans_that_were_not_changed_are_never_limited()
    {
        using var anonymous = factory.CreateClient();

        // No tweak: the count means nothing, so a plain request can't be refused by it.
        await JsonAsync(await anonymous.PostAsJsonAsync("/api/plans/generate", Request(tweak: null, tweaksUsed: 3)));
    }

    [Fact]
    public async Task The_count_is_checked_as_a_number()
    {
        using var anonymous = factory.CreateClient();

        var response = await anonymous.PostAsJsonAsync("/api/plans/generate", Request(tweaksUsed: -1));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }
}
