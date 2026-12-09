using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using static LinkUp.Api.Tests.GroupTestApi;

namespace LinkUp.Api.Tests;

/// <summary>Advanced filters in plan generation (#304): premium only, and every plan respects them.</summary>
public sealed class AdvancedFiltersEndpointTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    // Matches enough of the seeded Lleida venues for the stub planner, also with wheelchair access required.
    private static object PlanRequest(object? filters) => new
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
            filters,
        },
    };

    private static readonly object Wheelchair = new { wheelchairAccessible = true };

    private Task MakePremiumAsync(Account account) => factory.WithDbAsync(async db =>
    {
        var user = await db.Users.SingleAsync(u => u.Id == account.Id);
        user.PremiumUntil = DateTimeOffset.UtcNow.AddDays(30);
        return await db.SaveChangesAsync();
    });

    private static async Task AssertPremiumRequiredAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        var problem = await JsonAsync(response, expected);
        Assert.Equal("premium_required", problem.GetProperty("code").GetString());
        Assert.Equal("Advanced filters are a premium feature.", problem.GetProperty("title").GetString());
    }

    [Fact]
    public async Task Without_a_login_filters_ask_you_to_log_in_with_premium()
    {
        using var anonymous = factory.CreateClient();

        var response = await anonymous.PostAsJsonAsync("/api/plans/generate", PlanRequest(Wheelchair));

        await AssertPremiumRequiredAsync(response, HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task A_free_account_gets_a_clear_error()
    {
        var free = await NewAccountAsync(factory);

        var response = await free.Client.PostAsJsonAsync("/api/plans/generate", PlanRequest(Wheelchair));

        await AssertPremiumRequiredAsync(response, HttpStatusCode.Forbidden);
        var problem = await JsonAsync(response, HttpStatusCode.Forbidden);
        Assert.Contains("premium", problem.GetProperty("detail").GetString(), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Premium_that_has_run_out_counts_as_free()
    {
        var lapsed = await NewAccountAsync(factory);
        await factory.WithDbAsync(async db =>
        {
            (await db.Users.SingleAsync(u => u.Id == lapsed.Id)).PremiumUntil = DateTimeOffset.UtcNow.AddMinutes(-1);
            return await db.SaveChangesAsync();
        });

        var response = await lapsed.Client.PostAsJsonAsync("/api/plans/generate", PlanRequest(Wheelchair));

        await AssertPremiumRequiredAsync(response, HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Planning_without_filters_still_works_for_everyone()
    {
        using var anonymous = factory.CreateClient();
        var free = await NewAccountAsync(factory);

        await JsonAsync(await anonymous.PostAsJsonAsync("/api/plans/generate", PlanRequest(null)));
        // Filters that are all off are the same as none.
        await JsonAsync(await free.Client.PostAsJsonAsync("/api/plans/generate",
            PlanRequest(new { vegetarian = false, wheelchairAccessible = false })));
    }

    [Fact]
    public async Task A_premium_user_gets_plans_that_respect_the_filters()
    {
        var premium = await NewAccountAsync(factory);
        await MakePremiumAsync(premium);

        var body = await JsonAsync(await premium.Client.PostAsJsonAsync("/api/plans/generate",
            PlanRequest(new { wheelchairAccessible = true, maxPriceLevel = 2 })));

        var venueIds = body.GetProperty("plans").EnumerateArray()
            .SelectMany(plan => plan.GetProperty("items").EnumerateArray())
            .Select(item => int.Parse(item.GetProperty("venue").GetProperty("id").GetString()!))
            .Distinct().ToArray();
        Assert.NotEmpty(venueIds);
        var venues = await factory.WithDbAsync(db => db.Venues.Where(v => venueIds.Contains(v.Id)).ToListAsync());
        Assert.All(venues, venue =>
        {
            Assert.True(venue.WheelchairAccessible, $"{venue.Name} isn't known to be wheelchair accessible");
            Assert.InRange(venue.PriceLevel!.Value, 1, 2);
        });
    }

    [Fact]
    public async Task A_price_level_outside_1_to_4_is_rejected()
    {
        var premium = await NewAccountAsync(factory);
        await MakePremiumAsync(premium);

        var response = await premium.Client.PostAsJsonAsync("/api/plans/generate", PlanRequest(new { maxPriceLevel = 5 }));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Too_strict_filters_suggest_turning_some_off()
    {
        var premium = await NewAccountAsync(factory);
        await MakePremiumAsync(premium);

        // So strict that too few of the seeded venues match.
        var problem = await JsonAsync(
            await premium.Client.PostAsJsonAsync("/api/plans/generate", PlanRequest(new { setting = "outdoor", vegan = true, glutenFree = true, maxPriceLevel = 1, wheelchairAccessible = true })),
            HttpStatusCode.UnprocessableEntity);

        Assert.StartsWith("Try turning off some advanced filters.", problem.GetProperty("suggestion").GetString());
    }

    [Fact]
    public async Task Group_plans_with_filters_need_the_member_asking_to_be_premium()
    {
        var (ann, bob) = (await NewAccountAsync(factory), await NewAccountAsync(factory));
        await BefriendAsync(ann, bob);
        var groupId = await CreateGroupAsync(ann, "Crew", bob);

        await AssertPremiumRequiredAsync(
            await bob.Client.PostAsJsonAsync($"/api/groups/{groupId}/plans/generate", PlanRequest(Wheelchair)),
            HttpStatusCode.Forbidden);
        Assert.False(await factory.WithDbAsync(db => db.GroupPlanRounds.AnyAsync(r => r.GroupId == groupId)));

        await MakePremiumAsync(bob);
        await JsonAsync(await bob.Client.PostAsJsonAsync($"/api/groups/{groupId}/plans/generate", PlanRequest(Wheelchair)));
    }
}
