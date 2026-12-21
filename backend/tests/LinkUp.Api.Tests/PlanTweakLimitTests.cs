using System.Net;
using System.Net.Http.Json;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Planning;
using Microsoft.EntityFrameworkCore;
using static LinkUp.Api.Tests.GroupTestApi;

namespace LinkUp.Api.Tests;

/// <summary>Changing plans costs a change token (#449); a guest gets one free change per set of plans (#362).</summary>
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

    // Nothing matches a cinema at 5 in the morning in the middle of the ocean, so this fails with 422.
    private static object ImpossibleRequest() => new
    {
        preferences = new
        {
            budgetPerPerson = 0,
            groupSize = 1,
            activities = new[] { "cinema" },
            startTime = "2026-10-30T05:00:00Z",
            endTime = "2026-10-30T06:00:00Z",
            maxDistanceKm = 0.5,
            transport = new[] { "walking" },
            startLocation = new { latitude = 0, longitude = 0 },
        },
        tweak = "cheaper",
    };

    private static async Task AssertTweakLimitAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        var problem = await JsonAsync(response, expected);
        Assert.Equal("premium_required", problem.GetProperty("code").GetString());
        Assert.Equal("plan_tweak", problem.GetProperty("feature").GetString());
        Assert.Equal("Changing plans again is a premium feature.", problem.GetProperty("title").GetString());
    }

    private async Task MakePremiumAsync(Account account) => await factory.WithDbAsync(async db =>
    {
        (await db.Users.SingleAsync(u => u.Id == account.Id)).PremiumUntil = DateTimeOffset.UtcNow.AddDays(30);
        return await db.SaveChangesAsync();
    });

    private Task<(int Used, DateOnly? Month)> TokensAsync(Account account) => factory.WithDbAsync(async db =>
    {
        var user = await db.Users.SingleAsync(u => u.Id == account.Id);
        return (user.ChangeTokensUsed, user.ChangeTokensMonth);
    });

    private async Task<int> TokensLeftAsync(Account account) =>
        (await JsonAsync(await account.Client.GetAsync("/api/auth/me"))).GetProperty("changeTokensLeft").GetInt32();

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
    public async Task Changing_the_plans_again_asks_a_guest_to_log_in_with_premium()
    {
        using var anonymous = factory.CreateClient();

        var response = await anonymous.PostAsJsonAsync("/api/plans/generate", Request(tweaksUsed: 1));

        await AssertTweakLimitAsync(response, HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task A_free_account_has_one_change_token_and_a_change_spends_it()
    {
        var free = await NewAccountAsync(factory);
        Assert.Equal(1, await TokensLeftAsync(free));

        await JsonAsync(await free.Client.PostAsJsonAsync("/api/plans/generate", Request()));

        Assert.Equal(0, await TokensLeftAsync(free));
        Assert.Equal(1, (await TokensAsync(free)).Used);
    }

    [Theory]
    [InlineData("lessWalking")]
    [InlineData("cheaper")]
    [InlineData("different")]
    public async Task A_free_account_with_no_token_left_is_asked_to_go_premium_whatever_the_change(string tweak)
    {
        var free = await NewAccountAsync(factory);
        await JsonAsync(await free.Client.PostAsJsonAsync("/api/plans/generate", Request("cheaper")));

        var response = await free.Client.PostAsJsonAsync("/api/plans/generate", Request(tweak));

        await AssertTweakLimitAsync(response, HttpStatusCode.Forbidden);
        var problem = await JsonAsync(response, HttpStatusCode.Forbidden);
        Assert.Contains("free change", problem.GetProperty("detail").GetString());
        Assert.Contains("15", problem.GetProperty("detail").GetString());
        Assert.Equal(1, (await TokensAsync(free)).Used); // a refusal costs nothing
    }

    [Fact]
    public async Task The_count_the_app_sends_does_not_matter_to_an_account()
    {
        var free = await NewAccountAsync(factory);

        // The app says 5 changes, but the account has not spent a token: this one is allowed.
        await JsonAsync(await free.Client.PostAsJsonAsync("/api/plans/generate", Request(tweaksUsed: 5)));
        // The app says 0, but the token is gone: this one is refused.
        var response = await free.Client.PostAsJsonAsync("/api/plans/generate", Request(tweaksUsed: 0));

        await AssertTweakLimitAsync(response, HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task A_premium_account_has_fifteen_tokens_and_is_told_they_come_back_next_month()
    {
        var account = await NewAccountAsync(factory);
        await MakePremiumAsync(account);
        Assert.Equal(15, await TokensLeftAsync(account));
        await factory.WithDbAsync(async db =>
        {
            var user = await db.Users.SingleAsync(u => u.Id == account.Id);
            user.ChangeTokensUsed = 14;
            user.ChangeTokensMonth = ChangeTokens.MonthOf(DateTimeOffset.UtcNow);
            return await db.SaveChangesAsync();
        });

        await JsonAsync(await account.Client.PostAsJsonAsync("/api/plans/generate", Request()));
        Assert.Equal(0, await TokensLeftAsync(account));
        var response = await account.Client.PostAsJsonAsync("/api/plans/generate", Request());

        var problem = await JsonAsync(response, HttpStatusCode.Forbidden);
        Assert.Equal("change_tokens_used_up", problem.GetProperty("code").GetString());
        Assert.Equal("plan_tweak", problem.GetProperty("feature").GetString());
        Assert.Contains("next month", problem.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Tokens_come_back_in_a_new_month()
    {
        var free = await NewAccountAsync(factory);
        await factory.WithDbAsync(async db =>
        {
            var user = await db.Users.SingleAsync(u => u.Id == free.Id);
            user.ChangeTokensUsed = 1;
            user.ChangeTokensMonth = ChangeTokens.MonthOf(DateTimeOffset.UtcNow).AddMonths(-1);
            return await db.SaveChangesAsync();
        });
        Assert.Equal(1, await TokensLeftAsync(free));

        await JsonAsync(await free.Client.PostAsJsonAsync("/api/plans/generate", Request()));

        Assert.Equal((1, ChangeTokens.MonthOf(DateTimeOffset.UtcNow)), await TokensAsync(free));
    }

    [Fact]
    public async Task Plans_that_were_not_changed_cost_nothing()
    {
        var free = await NewAccountAsync(factory);

        await JsonAsync(await free.Client.PostAsJsonAsync("/api/plans/generate", Request(tweak: null)));

        Assert.Equal(1, await TokensLeftAsync(free));
        Assert.Equal(0, (await TokensAsync(free)).Used);
    }

    [Fact]
    public async Task Plans_that_were_not_changed_are_never_limited()
    {
        using var anonymous = factory.CreateClient();

        // No tweak: the count means nothing, so a plain request can't be refused by it.
        await JsonAsync(await anonymous.PostAsJsonAsync("/api/plans/generate", Request(tweak: null, tweaksUsed: 3)));
    }

    [Fact]
    public async Task A_change_that_fails_gives_the_token_back()
    {
        var free = await NewAccountAsync(factory);

        var response = await free.Client.PostAsJsonAsync("/api/plans/generate", ImpossibleRequest());

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal(1, await TokensLeftAsync(free));
        Assert.Equal(0, (await TokensAsync(free)).Used);
    }

    [Fact]
    public async Task A_group_change_spends_a_token_too_and_a_failed_one_gives_it_back()
    {
        var ann = await NewAccountAsync(factory);
        var groupId = await CreateGroupAsync(ann);

        var failed = await ann.Client.PostAsJsonAsync($"/api/groups/{groupId}/plans/generate", ImpossibleRequest());
        Assert.Equal(HttpStatusCode.UnprocessableEntity, failed.StatusCode);
        Assert.Equal(1, await TokensLeftAsync(ann));

        await JsonAsync(await ann.Client.PostAsJsonAsync($"/api/groups/{groupId}/plans/generate", Request()));
        Assert.Equal(0, await TokensLeftAsync(ann));

        var refused = await ann.Client.PostAsJsonAsync($"/api/groups/{groupId}/plans/generate", Request());
        await AssertTweakLimitAsync(refused, HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task The_count_is_checked_as_a_number()
    {
        using var anonymous = factory.CreateClient();

        var response = await anonymous.PostAsJsonAsync("/api/plans/generate", Request(tweaksUsed: -1));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }
}
