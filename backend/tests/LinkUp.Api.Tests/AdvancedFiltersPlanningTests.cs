using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using static LinkUp.Api.Tests.GroupTestApi;

namespace LinkUp.Api.Tests;

/// <summary>
/// Advanced filters through plan generation (#306): the planner (AI or stub) only ever sees venues that match, so
/// every plan respects the filters, for solo and group plans alike.
/// </summary>
public sealed class AdvancedFiltersPlanningTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private static object PlanRequest(string[] activities, object? filters) => new
    {
        preferences = new
        {
            budgetPerPerson = 40,
            groupSize = 2,
            activities,
            startTime = "2026-10-30T20:00:00Z",
            endTime = "2026-10-31T02:00:00Z",
            maxDistanceKm = 5,
            transport = new[] { "walking" },
            filters,
        },
    };

    /// <summary>The stub planner, recording which venues it was offered.</summary>
    private sealed class RecordingPlanner(IPlanCostService costs) : IPlanService
    {
        public List<Venue> Offered { get; } = [];

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, CancellationToken cancellationToken)
        {
            lock (Offered) Offered.AddRange(candidates);
            return new StubPlanService(costs).GeneratePlansAsync(preferences, candidates, cancellationToken);
        }
    }

    private (WebApplicationFactory<Program> App, RecordingPlanner Planner) Recording()
    {
        var planner = new RecordingPlanner(new PlanCostService());
        var app = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IPlanService>();
            services.AddSingleton<IPlanService>(planner);
        }));
        return (app, planner);
    }

    private async Task<Account> PremiumAccountAsync(WebApplicationFactory<Program> app)
    {
        var account = await NewAccountAsync(app);
        await factory.WithDbAsync(async db =>
        {
            (await db.Users.SingleAsync(u => u.Id == account.Id)).PremiumUntil = DateTimeOffset.UtcNow.AddDays(30);
            return await db.SaveChangesAsync();
        });
        return account;
    }

    public static TheoryData<string, string[], AdvancedFiltersDto> Requests => new()
    {
        { "terrace for drinks", ["drinks"], new AdvancedFiltersDto(Setting: SettingFilter.Outdoor) },
        { "vegetarian dinner", ["dinner"], new AdvancedFiltersDto(Vegetarian: true) },
        { "gluten-free dinner and drinks", ["dinner", "drinks"], new AdvancedFiltersDto(GlutenFree: true) },
        { "accessible and cheap", ["dinner", "drinks"], new AdvancedFiltersDto(MaxPriceLevel: 2, WheelchairAccessible: true) },
    };

    [Theory]
    [MemberData(nameof(Requests))]
    public async Task The_planner_only_sees_venues_that_match(string name, string[] activities, AdvancedFiltersDto filters)
    {
        var (app, planner) = Recording();
        using (app)
        {
            var premium = await PremiumAccountAsync(app);

            var response = await premium.Client.PostAsJsonAsync("/api/plans/generate", PlanRequest(activities, filters));

            Assert.True(response.StatusCode == HttpStatusCode.OK, $"\"{name}\": {response.StatusCode}");
            Assert.NotEmpty(planner.Offered);
            Assert.All(planner.Offered, venue =>
                Assert.True(AdvancedFilterSpec.Matches(venue, filters), $"\"{name}\" offered {venue.Name}"));
        }
    }

    [Fact]
    public async Task Without_filters_the_planner_sees_more_venues()
    {
        var (app, planner) = Recording();
        using (app)
        {
            var premium = await PremiumAccountAsync(app);

            await JsonAsync(await premium.Client.PostAsJsonAsync("/api/plans/generate", PlanRequest(["drinks"], null)));
            var unfiltered = planner.Offered.Count;
            planner.Offered.Clear();
            await JsonAsync(await premium.Client.PostAsJsonAsync("/api/plans/generate",
                PlanRequest(["drinks"], new AdvancedFiltersDto(Setting: SettingFilter.Outdoor))));

            Assert.InRange(planner.Offered.Count, 1, unfiltered - 1);
        }
    }

    [Fact]
    public async Task Group_plans_respect_the_filters_too()
    {
        var (app, planner) = Recording();
        using (app)
        {
            var (ann, bob) = (await PremiumAccountAsync(app), await NewAccountAsync(app));
            await BefriendAsync(ann, bob);
            var groupId = await CreateGroupAsync(ann, "Crew", bob);
            var filters = new AdvancedFiltersDto(WheelchairAccessible: true, Vegetarian: true);

            await JsonAsync(await ann.Client.PostAsJsonAsync($"/api/groups/{groupId}/plans/generate",
                PlanRequest(["dinner", "drinks"], filters)));

            Assert.NotEmpty(planner.Offered);
            Assert.All(planner.Offered, venue => Assert.True(AdvancedFilterSpec.Matches(venue, filters), venue.Name));
        }
    }

    [Fact]
    public async Task A_free_request_never_reaches_the_planner()
    {
        var (app, planner) = Recording();
        using (app)
        {
            var free = await NewAccountAsync(app);

            var response = await free.Client.PostAsJsonAsync("/api/plans/generate",
                PlanRequest(["drinks"], new AdvancedFiltersDto(Vegan: true)));

            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Empty(planner.Offered);
        }
    }

    [Fact]
    public async Task An_expired_or_bad_login_with_filters_gets_the_premium_error()
    {
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "not-a-real-token");

        var problem = await JsonAsync(await client.PostAsJsonAsync("/api/plans/generate",
            PlanRequest(["drinks"], new { vegan = true })), HttpStatusCode.Unauthorized);

        Assert.Equal("premium_required", problem.GetProperty("code").GetString());
    }

    [Theory]
    [InlineData("rooftop")]
    [InlineData("Outdoors")]
    public async Task An_unknown_setting_is_rejected(string setting)
    {
        var premium = await PremiumAccountAsync(factory);

        var response = await premium.Client.PostAsJsonAsync("/api/plans/generate",
            PlanRequest(["drinks"], new { setting }));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }
}
