using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Geo;
using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using static LinkUp.Api.Tests.GroupTestApi;

namespace LinkUp.Api.Tests;

/// <summary>The change a person can ask for when their plans are not quite right (#361).</summary>
public sealed class PlanTweakTests
{
    private static GeneratePlansRequest Request(
        PlanTweakKind? tweak = null, params string[] avoid) =>
        new(PlanTestData.Preferences(), tweak, avoid);

    [Fact]
    public void A_request_without_a_tweak_or_venues_to_avoid_has_none()
    {
        Assert.Null(PlanTweak.From(Request()));
    }

    [Fact]
    public void The_venues_to_avoid_are_read_and_ids_that_are_not_numbers_are_ignored()
    {
        var tweak = PlanTweak.From(Request(PlanTweakKind.Cheaper, "4", "x", "", "12"));

        Assert.NotNull(tweak);
        Assert.Equal(PlanTweakKind.Cheaper, tweak.Kind);
        Assert.Equal([4, 12], tweak.AvoidVenueIds.Order());
    }

    [Fact]
    public void Venues_to_avoid_without_a_tweak_mean_something_different()
    {
        var tweak = PlanTweak.From(Request(null, "3"));

        Assert.Equal(PlanTweakKind.Different, tweak?.Kind);
    }

    [Fact]
    public void Cheaper_filters_the_venues_with_seventy_percent_of_the_budget()
    {
        var tweak = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>());

        var narrowed = tweak.NarrowedFor(PlanTestData.Preferences() with { BudgetPerPerson = 40 });

        Assert.Equal(28, narrowed.BudgetPerPerson);
    }

    [Fact]
    public void Less_walking_halves_the_distance_from_the_start_but_never_below_the_minimum()
    {
        var tweak = new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int>());
        var start = new GeoPointDto(41.6176, 0.62);

        Assert.Equal(2, tweak.NarrowedFor(PlanTestData.Preferences() with { StartLocation = start, MaxDistanceKm = 4 }).MaxDistanceKm);
        Assert.Equal(PreferenceRules.MinDistanceKm,
            tweak.NarrowedFor(PlanTestData.Preferences() with { StartLocation = start, MaxDistanceKm = 0.6 }).MaxDistanceKm);
    }

    [Fact]
    public void Less_walking_without_a_start_has_no_distance_to_narrow()
    {
        var tweak = new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int>());
        var preferences = PlanTestData.Preferences() with { MaxDistanceKm = 4 };

        Assert.Equal(preferences, tweak.NarrowedFor(preferences));
    }

    [Fact]
    public void Something_different_leaves_the_preferences_as_they_are()
    {
        var tweak = new PlanTweak(PlanTweakKind.Different, new HashSet<int> { 1 });
        var preferences = PlanTestData.Preferences();

        Assert.Equal(preferences, tweak.NarrowedFor(preferences));
    }

    private static PlanDto Plan(string id, decimal? cost, double km) =>
        new(id, id, "", [], cost, cost * 2, km);

    [Fact]
    public void Less_walking_shows_the_shortest_walk_first()
    {
        var plans = new[] { Plan("far", 10, 2.5), Plan("near", 30, 0.4), Plan("mid", 20, 1.0) };

        var ordered = new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int>()).Apply(plans).Plans;

        Assert.Equal(["near", "mid", "far"], ordered.Select(p => p.Id));
    }

    [Fact]
    public void Cheaper_shows_the_lowest_price_first_and_an_unknown_price_last()
    {
        var plans = new[] { Plan("unknown", null, 1), Plan("dear", 30, 1), Plan("cheap", 12, 1) };

        var ordered = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>()).Apply(plans).Plans;

        Assert.Equal(["cheap", "dear", "unknown"], ordered.Select(p => p.Id));
    }

    [Fact]
    public void Cheaper_shows_only_plans_that_cost_less_than_the_plans_the_person_saw()
    {
        // The budget is 300: it is the plans on the screen that cheaper has to beat.
        var plans = new[] { Plan("same", 40.5m, 1), Plan("cheap", 25, 1), Plan("dearer", 45.5m, 1), Plan("cheaper", 18, 1) };
        var tweak = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), ShownCostPerPerson: 40.5m);

        Assert.Equal(["cheaper", "cheap"], tweak.Apply(plans).Plans.Select(p => p.Id));
    }

    [Fact]
    public void Less_walking_shows_only_plans_that_walk_less_than_the_plans_the_person_saw()
    {
        var plans = new[] { Plan("same", 10, 1.3), Plan("short", 10, 0.3), Plan("long", 10, 3.3), Plan("tiny", 10, 0.1) };
        var tweak = new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int>(), ShownWalkingKm: 1.3);

        Assert.Equal(["tiny", "short"], tweak.Apply(plans).Plans.Select(p => p.Id));
    }

    [Fact]
    public void When_no_plan_is_better_all_are_returned_in_order_and_flagged_instead_of_leaving_nothing()
    {
        var plans = new[] { Plan("dear", 50, 1), Plan("same", 40, 1), Plan("dearer", 60, 1) };
        var tweak = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), ShownCostPerPerson: 40);

        var result = tweak.Apply(plans);

        Assert.Equal(["same", "dear", "dearer"], result.Plans.Select(p => p.Id));
        Assert.True(result.NothingBetter);
    }

    [Fact]
    public void A_strict_check_drops_one_stop_plans_even_when_nothing_else_remains()
    {
        var onlyOneStop = new List<PlanDto> { Stops("a", 1), Stops("b", 1) };
        var preferences = PlanTestData.Preferences();

        Assert.Empty(PlanGenerator.WithEnoughStops(onlyOneStop, preferences, strict: true));
        Assert.Equal(2, PlanGenerator.WithEnoughStops(onlyOneStop, preferences).Count);
    }

    [Fact]
    public void Plans_that_improve_the_ask_but_make_the_other_measure_clearly_worse_are_shown_as_a_trade_off()
    {
        // Shorter walks than the 1.3 km seen, but all cost clearly more than the 30 per person seen.
        var plans = new[] { Plan("a", 40, 0.3), Plan("b", 36, 0.8), Plan("c", 20, 2.0) };
        var tweak = new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int>(), 30m, 1.3);

        var result = tweak.Apply(plans);

        Assert.Equal(["a", "b"], result.Plans.Select(p => p.Id));
        Assert.True(result.TradeOff);
        Assert.False(result.NothingBetter);
    }

    [Fact]
    public void A_cheaper_trade_off_is_cheaper_with_clearly_more_walking()
    {
        var plans = new[] { Plan("far", 10, 5.0), Plan("dear", 50, 0.5) };
        var tweak = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), 30m, 1.0);

        var result = tweak.Apply(plans);

        Assert.Equal(["far"], result.Plans.Select(p => p.Id));
        Assert.True(result.TradeOff);
    }

    [Fact]
    public void Plans_that_beat_both_are_not_a_trade_off()
    {
        var plans = new[] { Plan("a", 20, 0.5), Plan("b", 28, 0.9) };
        var tweak = new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int>(), 30m, 1.3);

        Assert.False(tweak.Apply(plans).TradeOff);
    }

    [Fact]
    public void One_better_plan_is_shown_by_itself()
    {
        var plans = new[] { Plan("dear", 50, 1), Plan("one", 20, 1), Plan("dearer", 60, 1) };
        var tweak = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), ShownCostPerPerson: 40);

        var result = tweak.Apply(plans);

        Assert.Equal(["one"], result.Plans.Select(p => p.Id));
        Assert.False(result.NothingBetter);
    }

    [Fact]
    public void Plans_that_are_better_are_not_flagged_as_nothing_better()
    {
        var plans = new[] { Plan("a", 20, 1), Plan("b", 25, 1), Plan("c", 50, 1) };
        var tweak = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), ShownCostPerPerson: 40);

        Assert.False(tweak.Apply(plans).NothingBetter);
        Assert.False(new PlanTweak(PlanTweakKind.Different, new HashSet<int>()).Apply(plans).NothingBetter);
    }

    [Fact]
    public void A_cheaper_plan_may_not_walk_clearly_more_than_the_plans_the_person_saw()
    {
        var plans = new[] { Plan("far", 10, 3.0), Plan("near", 20, 1.0), Plan("alike", 25, 1.1), Plan("far2", 15, 2.5) };
        var tweak = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), 40m, 1.0);

        // 1.0 km shown: up to 1.1 km is the same walk, 2.5 and 3.0 km are not.
        Assert.Equal(["near", "alike"], tweak.Apply(plans).Plans.Select(p => p.Id));
    }

    [Fact]
    public void A_plan_with_less_walking_may_not_cost_clearly_more_than_the_plans_the_person_saw()
    {
        var plans = new[] { Plan("dear", 40, 0.2), Plan("fair", 33, 0.3), Plan("same", 30, 0.4), Plan("long", 20, 2.0) };
        var tweak = new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int>(), 30m, 1.3);

        // 30 per person shown: up to 33 is the same price, 40 is not.
        Assert.Equal(["fair", "same"], tweak.Apply(plans).Plans.Select(p => p.Id).Order());
    }

    [Fact]
    public void The_other_measure_gets_a_limit_a_little_above_what_was_shown()
    {
        var tweak = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), 30m, 1.0);

        Assert.Equal(33m, tweak.CostLimit);
        Assert.Equal(1.1, tweak.WalkingLimit);
        // Short walks get a minimum of 100 m of slack.
        Assert.Equal(0.23, new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), 30m, 0.13).WalkingLimit);
    }

    [Fact]
    public void The_targets_are_a_share_of_the_plans_shown_with_a_minimum_for_the_walk()
    {
        var tweak = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), 40m, 1.3);
        Assert.Equal(28m, tweak.CostTarget);
        Assert.Equal(0.7, tweak.WalkingTarget); // half of 1.3, rounded to one decimal

        var none = new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), 40m, 0);
        Assert.Equal(PlanTweak.MinWalkingTargetKm, none.WalkingTarget);
        Assert.Null(new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>()).CostTarget);
    }

    [Fact]
    public void The_shown_plans_come_from_the_request()
    {
        var request = new GeneratePlansRequest(
            PlanTestData.Preferences(), PlanTweakKind.Cheaper, null, ShownCostPerPerson: 31, ShownWalkingKm: 1.1);

        var tweak = PlanTweak.From(request);

        Assert.Equal(31m, tweak?.ShownCostPerPerson);
        Assert.Equal(1.1, tweak?.ShownWalkingKm);
    }

    [Fact]
    public void The_input_gives_the_ai_the_aim_and_the_limit_for_cheaper_and_less_walking()
    {
        var venue = PlanTestData.Venue(7);
        var shown = (decimal?)40m;

        using var cheaper = JsonDocument.Parse(PlanPrompt.BuildInput(PlanTestData.Preferences(), [venue],
            tweak: new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), shown, 1.3)));
        // The change asked for is the aim; the other measure is a limit, a little above what was shown.
        Assert.Equal(28m, cheaper.RootElement.GetProperty("targetMaxCostPerPerson").GetDecimal());
        Assert.Equal(1.43, cheaper.RootElement.GetProperty("targetMaxWalkingKm").GetDouble());

        using var walking = JsonDocument.Parse(PlanPrompt.BuildInput(PlanTestData.Preferences(), [venue],
            tweak: new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int>(), shown, 1.3)));
        Assert.Equal(0.7, walking.RootElement.GetProperty("targetMaxWalkingKm").GetDouble());
        Assert.Equal(44m, walking.RootElement.GetProperty("targetMaxCostPerPerson").GetDecimal());

        using var different = JsonDocument.Parse(PlanPrompt.BuildInput(PlanTestData.Preferences(), [venue],
            tweak: new PlanTweak(PlanTweakKind.Different, new HashSet<int>(), shown, 1.3)));
        Assert.False(different.RootElement.TryGetProperty("targetMaxCostPerPerson", out _));
        Assert.False(different.RootElement.TryGetProperty("targetMaxWalkingKm", out _));
    }

    private static PlanItemDto Stop(int index) => new(
        new VenueDto(index.ToString(), $"Venue {index}", Activity.Drinks, "Carrer Major", 41.6, 0.6, 2),
        PlanTestData.Start.AddHours(index), PlanTestData.Start.AddHours(index + 1), 10, 0.2);

    private static PlanDto Stops(string id, int stops) =>
        new(id, id, "", Enumerable.Range(0, stops).Select(i => Stop(i)).ToList(), 20, 40, 1);

    [Fact]
    public void A_one_venue_night_is_dropped_when_several_activities_are_selected_and_enough_plans_remain()
    {
        var plans = new List<PlanDto> { Stops("a", 2), Stops("one", 1), Stops("b", 3) };

        var shown = PlanGenerator.WithEnoughStops(plans, PlanTestData.Preferences());

        Assert.Equal(["a", "b"], shown.Select(p => p.Id));
    }

    [Fact]
    public void One_venue_plans_stay_when_dropping_them_would_leave_too_few_plans_or_only_one_activity_is_selected()
    {
        var plans = new List<PlanDto> { Stops("a", 2), Stops("one", 1), Stops("two", 1) };

        Assert.Equal(3, PlanGenerator.WithEnoughStops(plans, PlanTestData.Preferences()).Count);
        var single = PlanTestData.Preferences() with { Activities = [Activity.Dinner] };
        Assert.Equal(3, PlanGenerator.WithEnoughStops(plans, single).Count);
    }

    [Fact]
    public void Without_targets_keeps_the_kind_and_the_venues_to_avoid_but_not_the_numbers()
    {
        var tweak = new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int> { 3 }, 20.5m, 1.6);

        var plain = tweak.WithoutTargets();

        Assert.True(tweak.HasTargets);
        Assert.False(plain.HasTargets);
        Assert.Equal(PlanTweakKind.LessWalking, plain.Kind);
        Assert.Equal([3], plain.AvoidVenueIds);
        Assert.Null(plain.CostLimit);
        Assert.Null(plain.WalkingTarget);
    }

    [Fact]
    public void Something_different_keeps_the_order_the_planner_gave()
    {
        var plans = new[] { Plan("b", 30, 2), Plan("a", 10, 1) };

        var ordered = new PlanTweak(PlanTweakKind.Different, new HashSet<int>()).Apply(plans).Plans;

        Assert.Equal(["b", "a"], ordered.Select(p => p.Id));
    }

    [Fact]
    public void A_request_without_a_tweak_gets_the_plain_instructions_and_nothing_about_tweaks()
    {
        Assert.Equal(PlanPrompt.Instructions, PlanPrompt.InstructionsFor(null));
        Assert.DoesNotContain("`tweak`", PlanPrompt.Instructions);
        Assert.DoesNotContain("avoidVenueIds", PlanPrompt.Instructions);
    }

    [Theory]
    [InlineData(PlanTweakKind.LessWalking, "`lessWalking`", new[] { "`cheaper`", "`different`" })]
    [InlineData(PlanTweakKind.Cheaper, "`cheaper`", new[] { "`lessWalking`", "`different`" })]
    [InlineData(PlanTweakKind.Different, "`different`", new[] { "`lessWalking`", "`cheaper`" })]
    public void A_tweak_adds_the_rules_for_its_own_kind_only(PlanTweakKind kind, string own, string[] others)
    {
        var instructions = PlanPrompt.InstructionsFor(new PlanTweak(kind, new HashSet<int> { 1 }));

        Assert.StartsWith(PlanPrompt.Instructions, instructions);
        Assert.Contains("14. `tweak` appears", instructions);
        Assert.Contains(own, instructions);
        foreach (var other in others) Assert.DoesNotContain(other, instructions);
        Assert.Contains("15. `avoidVenueIds`", instructions);
    }

    [Fact]
    public void The_targets_are_explained_only_when_there_are_some_and_the_avoid_rule_only_with_venues_to_avoid()
    {
        var plain = PlanPrompt.InstructionsFor(new PlanTweak(PlanTweakKind.Different, new HashSet<int>()));
        var withTargets = PlanPrompt.InstructionsFor(new PlanTweak(PlanTweakKind.Cheaper, new HashSet<int>(), 30m, 1.0));

        Assert.DoesNotContain("targetMaxWalkingKm", plain);
        Assert.DoesNotContain("avoidVenueIds", plain);
        Assert.Contains("targetMaxWalkingKm", withTargets);
        Assert.Contains("Never return an empty list", withTargets);
        Assert.DoesNotContain("avoidVenueIds", withTargets);
    }

    [Fact]
    public void The_input_names_the_tweak_and_only_the_seen_venues_the_ai_can_still_pick()
    {
        var kept = PlanTestData.Venue(7);
        var other = PlanTestData.Venue(9);
        var tweak = new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int> { 7, 99 });

        using var input = JsonDocument.Parse(
            PlanPrompt.BuildInput(PlanTestData.Preferences(), [kept, other], tweak: tweak));
        var root = input.RootElement;

        Assert.Equal("lessWalking", root.GetProperty("tweak").GetString());
        Assert.Equal([7], root.GetProperty("avoidVenueIds").EnumerateArray().Select(id => id.GetInt32()));
    }

    [Fact]
    public void Only_less_walking_sends_the_coordinates_of_the_venues()
    {
        var venue = PlanTestData.Venue(7);

        using var lessWalking = JsonDocument.Parse(PlanPrompt.BuildInput(
            PlanTestData.Preferences(), [venue], tweak: new PlanTweak(PlanTweakKind.LessWalking, new HashSet<int>())));
        var sent = lessWalking.RootElement.GetProperty("venues")[0];
        Assert.Equal(41.6176, sent.GetProperty("latitude").GetDouble());
        Assert.Equal(0.62, sent.GetProperty("longitude").GetDouble());

        foreach (var kind in new[] { PlanTweakKind.Cheaper, PlanTweakKind.Different })
        {
            using var other = JsonDocument.Parse(PlanPrompt.BuildInput(
                PlanTestData.Preferences(), [venue], tweak: new PlanTweak(kind, new HashSet<int>())));
            Assert.False(other.RootElement.GetProperty("venues")[0].TryGetProperty("latitude", out _));
        }

        using var none = JsonDocument.Parse(PlanPrompt.BuildInput(PlanTestData.Preferences(), [venue]));
        Assert.False(none.RootElement.GetProperty("venues")[0].TryGetProperty("longitude", out _));
    }

    [Fact]
    public void Without_a_tweak_the_input_has_neither_field()
    {
        using var input = JsonDocument.Parse(PlanPrompt.BuildInput(PlanTestData.Preferences(), [PlanTestData.Venue(7)]));

        Assert.False(input.RootElement.TryGetProperty("tweak", out _));
        Assert.False(input.RootElement.TryGetProperty("avoidVenueIds", out _));
    }
}

/// <summary>Regenerating through the endpoint: what the planner is offered, and what comes back.</summary>
public sealed class PlanTweakEndpointTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private static readonly GeoPointDto Centre = new(41.6176, 0.62);

    private static object Body(
        PlanTweakKind? tweak = null, string[]? avoid = null, decimal budget = 40, double distance = 4,
        bool withStart = false, decimal? shownCost = null, double? shownKm = null) => new
        {
            preferences = new
            {
                budgetPerPerson = budget,
                groupSize = 2,
                activities = new[] { "dinner", "drinks" },
                startTime = "2026-10-30T20:00:00Z",
                endTime = "2026-10-31T02:00:00Z",
                maxDistanceKm = distance,
                transport = new[] { "walking" },
                startLocation = withStart ? Centre : null,
            },
            tweak = tweak is null ? null : char.ToLowerInvariant(tweak.ToString()![0]) + tweak.ToString()![1..],
            avoidVenueIds = avoid,
            shownCostPerPerson = shownCost,
            shownWalkingKm = shownKm,
        };

    /// <summary>The stub planner, recording the venues and the tweak it was given.</summary>
    private sealed class RecordingPlanner(IPlanCostService costs) : IPlanService
    {
        public List<int> Offered { get; } = [];
        public PlanTweak? Tweak { get; private set; }

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, CancellationToken cancellationToken) =>
            new StubPlanService(costs).GeneratePlansAsync(preferences, candidates, cancellationToken);

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, TasteProfile? taste,
            OutdoorAvailability? outdoor, PlanTweak? tweak, CancellationToken cancellationToken)
        {
            lock (Offered)
            {
                Offered.Clear();
                Offered.AddRange(candidates.Select(v => v.Id));
                Tweak = tweak;
            }

            return new StubPlanService(costs).GeneratePlansAsync(preferences, candidates, taste, outdoor, cancellationToken);
        }
    }

    /// <summary>Gives up whenever the tweak comes with numbers to meet, like the AI does when they can't be met.</summary>
    private sealed class GivesUpWithTargets(IPlanCostService costs) : IPlanService
    {
        public List<PlanTweak?> Calls { get; } = [];

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, CancellationToken cancellationToken) =>
            new StubPlanService(costs).GeneratePlansAsync(preferences, candidates, cancellationToken);

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, TasteProfile? taste,
            OutdoorAvailability? outdoor, PlanTweak? tweak, CancellationToken cancellationToken)
        {
            lock (Calls) Calls.Add(tweak);
            if (tweak?.HasTargets == true) throw new PlanGenerationException("Gave up with 0 distinct plan(s).");
            return new StubPlanService(costs).GeneratePlansAsync(preferences, candidates, taste, outdoor, cancellationToken);
        }
    }

    [Fact]
    public async Task When_the_targets_cannot_be_met_the_tweak_plans_again_without_them_instead_of_failing()
    {
        var planner = new GivesUpWithTargets(new PlanCostService());
        using var app = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IPlanService>();
            services.AddSingleton<IPlanService>(planner);
        }));

        var response = await app.CreateClient().PostAsJsonAsync("/api/plans/generate",
            Body(PlanTweakKind.LessWalking, ["1"], shownCost: 20.5m, shownKm: 1.6));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(2, planner.Calls.Count);
        Assert.True(planner.Calls[0]?.HasTargets);
        Assert.False(planner.Calls[1]?.HasTargets);
        Assert.Equal(PlanTweakKind.LessWalking, planner.Calls[1]?.Kind);
    }

    /// <summary>Gives up while venues are left out, and plans when all are open to it.</summary>
    private sealed class GivesUpWhenVenuesAreLeftOut(IPlanCostService costs) : IPlanService
    {
        public List<PlanTweak?> Calls { get; } = [];

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, CancellationToken cancellationToken) =>
            new StubPlanService(costs).GeneratePlansAsync(preferences, candidates, cancellationToken);

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, TasteProfile? taste,
            OutdoorAvailability? outdoor, PlanTweak? tweak, CancellationToken cancellationToken)
        {
            lock (Calls) Calls.Add(tweak);
            if (tweak?.AvoidVenueIds.Count > 0) throw new PlanGenerationException("Gave up with 0 distinct plan(s).");
            return new StubPlanService(costs).GeneratePlansAsync(preferences, candidates, taste, outdoor, cancellationToken);
        }
    }

    [Fact]
    public async Task Something_different_plans_again_from_all_venues_when_the_ones_left_out_leave_too_little()
    {
        var planner = new GivesUpWhenVenuesAreLeftOut(new PlanCostService());
        using var app = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IPlanService>();
            services.AddSingleton<IPlanService>(planner);
        }));

        var response = await app.CreateClient().PostAsJsonAsync("/api/plans/generate", Body(PlanTweakKind.Different, ["1"]));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(2, planner.Calls.Count);
        Assert.NotEmpty(planner.Calls[0]!.AvoidVenueIds);
        Assert.Empty(planner.Calls[1]!.AvoidVenueIds);
    }

    [Fact]
    public async Task A_failure_that_also_happens_with_every_venue_is_still_a_failure_after_one_more_try()
    {
        var planner = new AlwaysFails();
        using var app = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IPlanService>();
            services.AddSingleton<IPlanService>(planner);
        }));

        var response = await app.CreateClient().PostAsJsonAsync("/api/plans/generate", Body(PlanTweakKind.Different, ["1"]));

        Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
        Assert.Equal(2, planner.Calls);
    }

    [Fact]
    public async Task When_cheaper_cannot_be_planned_even_without_targets_the_answer_is_nothing_better_not_an_error()
    {
        var planner = new AlwaysFails();
        using var app = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IPlanService>();
            services.AddSingleton<IPlanService>(planner);
        }));

        var response = await app.CreateClient().PostAsJsonAsync("/api/plans/generate",
            Body(PlanTweakKind.Cheaper, ["1"], shownCost: 20.5m));
        var json = await JsonAsync(response);

        Assert.Equal(2, planner.Calls); // with the numbers, then without
        Assert.Empty(json.GetProperty("plans").EnumerateArray());
        Assert.True(json.GetProperty("nothingBetter").GetBoolean());
    }

    private sealed class AlwaysFails : IPlanService
    {
        public int Calls { get; private set; }

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, CancellationToken cancellationToken) =>
            throw new PlanGenerationException("Gave up.");

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, TasteProfile? taste,
            OutdoorAvailability? outdoor, PlanTweak? tweak, CancellationToken cancellationToken)
        {
            Calls++;
            throw new PlanGenerationException("Gave up.");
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

    private static IEnumerable<int> VenueIds(JsonElement response) => response.GetProperty("plans").EnumerateArray()
        .SelectMany(plan => plan.GetProperty("items").EnumerateArray())
        .Select(item => int.Parse(item.GetProperty("venue").GetProperty("id").GetString()!));

    [Fact]
    public async Task The_venues_a_person_already_saw_are_not_offered_again()
    {
        var (app, planner) = Recording();
        using (app)
        {
            var client = app.CreateClient();
            var first = await JsonAsync(await client.PostAsJsonAsync("/api/plans/generate", Body()));
            var seen = VenueIds(first).Distinct().ToList();
            Assert.NotEmpty(seen);

            var again = await client.PostAsJsonAsync("/api/plans/generate",
                Body(PlanTweakKind.Different, seen.Select(id => id.ToString()).ToArray()));

            Assert.Equal(HttpStatusCode.OK, again.StatusCode);
            Assert.NotEmpty(planner.Offered);
            Assert.Empty(planner.Offered.Intersect(seen));
            Assert.Equal(PlanTweakKind.Different, planner.Tweak?.Kind);
        }
    }

    [Fact]
    public async Task Venues_to_avoid_alone_ask_for_something_different()
    {
        var (app, planner) = Recording();
        using (app)
        {
            var response = await app.CreateClient().PostAsJsonAsync("/api/plans/generate", Body(null, ["1"]));

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal(PlanTweakKind.Different, planner.Tweak?.Kind);
        }
    }

    [Fact]
    public async Task Avoiding_every_venue_plans_the_request_as_it_was_instead_of_failing()
    {
        var (app, planner) = Recording();
        using (app)
        {
            var client = app.CreateClient();
            await JsonAsync(await client.PostAsJsonAsync("/api/plans/generate", Body(withStart: true, distance: 1)));
            var everything = planner.Offered.ToList();
            Assert.InRange(everything.Count, 2, 30); // few enough to name them all

            var response = await client.PostAsJsonAsync("/api/plans/generate",
                Body(PlanTweakKind.Different, everything.Select(id => id.ToString()).ToArray(), withStart: true, distance: 1));

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal(everything.Order(), planner.Offered.Order());
        }
    }

    [Fact]
    public async Task Cheaper_offers_only_venues_that_fit_seventy_percent_of_the_budget()
    {
        var (app, planner) = Recording();
        using (app)
        {
            var client = app.CreateClient();
            await JsonAsync(await client.PostAsJsonAsync("/api/plans/generate", Body(budget: 40)));
            var normal = planner.Offered.ToList();

            await JsonAsync(await client.PostAsJsonAsync("/api/plans/generate", Body(PlanTweakKind.Cheaper, budget: 40)));
            var cheaper = planner.Offered.ToList();
            var cheaperTweak = planner.Tweak;

            await JsonAsync(await client.PostAsJsonAsync("/api/plans/generate", Body(budget: 28)));
            var atTheLowerBudget = planner.Offered.ToList();

            Assert.Equal(PlanTweakKind.Cheaper, cheaperTweak?.Kind);
            Assert.Equal(atTheLowerBudget.Order(), cheaper.Order());
            Assert.True(cheaper.Count <= normal.Count);
            Assert.Empty(cheaper.Except(normal));
        }
    }

    [Fact]
    public async Task Less_walking_offers_only_venues_within_half_the_distance_of_the_start()
    {
        var (app, planner) = Recording();
        using (app)
        {
            var client = app.CreateClient();
            await JsonAsync(await client.PostAsJsonAsync("/api/plans/generate", Body(withStart: true, distance: 4)));
            var normal = planner.Offered.ToList();

            await JsonAsync(await client.PostAsJsonAsync("/api/plans/generate",
                Body(PlanTweakKind.LessWalking, withStart: true, distance: 4)));
            var near = planner.Offered.ToList();
            var all = await factory.WithDbAsync(db => Task.FromResult(db.Venues.ToList()));

            Assert.Equal(PlanTweakKind.LessWalking, planner.Tweak?.Kind);
            Assert.NotEmpty(near);
            Assert.True(near.Count <= normal.Count);
            Assert.All(near, id =>
            {
                var venue = all.Single(v => v.Id == id);
                Assert.True(
                    GeoDistance.HaversineKm(Centre.Latitude, Centre.Longitude, venue.Latitude, venue.Longitude) <= 2.0001,
                    venue.Name);
            });
        }
    }

    [Fact]
    public async Task Less_walking_shows_the_plan_with_the_shortest_walk_first()
    {
        var (app, _) = Recording();
        using (app)
        {
            var response = await JsonAsync(await app.CreateClient().PostAsJsonAsync("/api/plans/generate",
                Body(PlanTweakKind.LessWalking, withStart: true, distance: 6)));

            var distances = response.GetProperty("plans").EnumerateArray()
                .Select(plan => plan.GetProperty("totalDistanceKm").GetDouble()).ToList();
            Assert.Equal(distances.Order(), distances);
        }
    }

    [Fact]
    public async Task A_request_without_a_tweak_plans_as_before()
    {
        var (app, planner) = Recording();
        using (app)
        {
            var response = await app.CreateClient().PostAsJsonAsync("/api/plans/generate", Body());

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Null(planner.Tweak);
        }
    }

    [Fact]
    public async Task More_than_thirty_venues_to_avoid_is_a_bad_request()
    {
        var (app, _) = Recording();
        using (app)
        {
            var response = await app.CreateClient().PostAsJsonAsync("/api/plans/generate",
                Body(PlanTweakKind.Different, Enumerable.Range(1, 31).Select(i => i.ToString()).ToArray()));

            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
    }

    [Fact]
    public async Task An_unknown_tweak_is_a_bad_request()
    {
        var (app, _) = Recording();
        using (app)
        {
            var body = new
            {
                preferences = ((dynamic)Body()).preferences,
                tweak = "fancier",
            };

            var response = await app.CreateClient().PostAsJsonAsync("/api/plans/generate", body);

            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
    }
}
