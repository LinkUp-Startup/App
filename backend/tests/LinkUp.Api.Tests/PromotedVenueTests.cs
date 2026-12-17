using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Options;
using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using static LinkUp.Api.Tests.PlanTestData;

namespace LinkUp.Api.Tests;

public sealed class PromotedVenuePostgresTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    [Fact]
    public async Task Only_eligible_and_fully_priced_promotions_reach_the_planner()
    {
        await factory.WithDbAsync(async db =>
        {
            await using var transaction = await db.Database.BeginTransactionAsync();
            var venues = Enumerable.Range(9100, 10).Select(id => Venue(id, latitude: 50)).ToArray();
            Assert.All(venues, v => Assert.False(v.IsPromoted));
            foreach (var venue in venues.Skip(1)) venue.IsPromoted = true;
            venues[1].EntranceFee = 50;
            venues[2].EntranceFee = 80;
            venues[3].EntranceFee = null;
            venues[4].OpeningHours.Clear();
            venues[5].OpeningHours[0].Day = DayOfWeek.Monday;
            venues[6].Category = VenueCategory.Nightclub;
            venues[7].Latitude = 51;
            venues[8].IsActive = false;
            venues[9].OpeningHours[0].Closes = new(20, 0);
            db.Venues.AddRange(venues);
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();

            var preferences = Preferences() with
            {
                BudgetPerPerson = 50, GroupSize = 2, StartLocation = new(50, 0.62),
            };
            var filter = new VenueFilteringService(db);
            var candidates = await filter.FilterAsync(preferences, 50, 0.62, default);
            Assert.Equal([9100, 9101, 9103], candidates.Select(v => v.Id));
            Assert.Equal([false, true, true], candidates.Select(v => v.IsPromoted));
            Assert.Empty(await filter.FilterAsync(preferences with { Transport = [] }, default));

            var costs = new PlanCostService();
            var generator = new PlanGenerator(new StubPlanService(costs), filter, costs,
                Microsoft.Extensions.Options.Options.Create(new PlanGenerationOptions()), new TestForecast());
            var result = await generator.GenerateAsync(preferences, default);
            var plans = Assert.IsType<PlanGenerationResult.Generated>(result).Plans;
            Assert.Equal(["9101", "9100"], plans.Select(PlanValidator.VenueKey));
            Assert.Equal(100m, plans[0].EstimatedTotalCost);

            var fewer = await generator.GenerateAsync(preferences with { BudgetPerPerson = 49 }, default);
            Assert.IsType<PlanGenerationResult.TooFewCandidates>(fewer);
            return 0;
        });
    }
}

public sealed class PromotedVenueTests
{
    private sealed class EqualDraws : Random
    {
        public override double NextDouble() => 0.5;
    }

    [Fact]
    public void On_equal_draws_promotion_breaks_a_tie_but_does_not_override_taste_or_activity_balance()
    {
        var ordinary = Venue(1);
        var promoted = Promoted(2);
        var dinner = Venue(3, VenueCategory.Restaurant);
        var candidates = new[] { ordinary, promoted, dinner };
        int[] Pick(TasteProfile? taste) => CandidateSelector.Select(
            candidates, [Activity.Drinks, Activity.Dinner], 2, new EqualDraws(), taste)
            .Select(v => v.Id).ToArray();

        Assert.Equal([2, 3], Pick(null));
        Assert.Equal([1, 3], Pick(TasteProfile.From([new RatedVenue(1, VenueCategory.Bar, true, Start)])));
        Assert.Equal([1, 3], Pick(TasteProfile.From([new RatedVenue(2, VenueCategory.Bar, false, Start)])));
        promoted.IsPromoted = false;
        Assert.Equal([1, 3], Pick(null));
    }

    private static Venue Promoted(int id)
    {
        var venue = Venue(id);
        venue.IsPromoted = true;
        return venue;
    }

    [Fact]
    public void Promotion_increases_selection_odds_without_displacing_likes_or_guaranteeing_inclusion()
    {
        var ordinary = Venue(1);
        var promoted = Promoted(2);
        var liked = Venue(3);
        var taste = TasteProfile.From([new RatedVenue(3, VenueCategory.Bar, true, Start)]);
        var random = new Random(333);
        var picks = Enumerable.Range(0, 3000).Select(_ => CandidateSelector.Select(
            [ordinary, promoted, liked], [Activity.Drinks], 1, random, taste).Single()).ToList();
        Assert.InRange(picks.Count(v => v == ordinary), 400, 700);
        Assert.InRange(picks.Count(v => v == promoted), 701, 1000);
        Assert.InRange(picks.Count(v => v == liked), 1400, 1800);
    }

    [Theory]
    [InlineData(20, 21, false)]
    [InlineData(21, 22, true)]
    [InlineData(24, 25, true)]
    [InlineData(25, 26, false)]
    public void Only_open_stops_count_towards_the_limit(int start, int end, bool open)
    {
        var first = Venue(1, opens: new(21, 0), closes: new(1, 0));
        first.IsPromoted = true;
        var plan = new AiPlan("Night", "", [new AiStop(1, At(start), At(end)), new AiStop(1, At(start), At(end))]);
        var result = PlanValidator.Validate([plan], [first], Preferences(), new PlanCostService());
        if (open)
            Assert.Equal("1", Assert.Single(Assert.Single(result.Plans).Items).Venue.Id);
        else
            Assert.Empty(result.Plans);
    }

    [Fact]
    public async Task Stub_reports_an_unusable_window_when_a_promotion_only_overlaps_for_minutes()
    {
        var venue = Promoted(1);
        venue.OpeningHours[0].Closes = new(20, 15);
        await Assert.ThrowsAsync<PlanGenerationException>(() => new StubPlanService(new PlanCostService())
            .GeneratePlansAsync(Preferences(), [venue], default));
    }

    [Fact]
    public async Task Stub_skips_closed_promotions_and_fits_overnight_visits()
    {
        var closed = Promoted(1);
        closed.OpeningHours.Clear();
        var late = Promoted(2);
        late.OpeningHours[0].Opens = new(23, 30);
        late.OpeningHours[0].Closes = new(1, 0);
        var plans = await new StubPlanService(new PlanCostService()).GeneratePlansAsync(
            Preferences(), [Venue(4), closed, Promoted(3), late, Promoted(5)], default);

        Assert.Equal(["3", "2"], plans.Select(PlanValidator.VenueKey));
        var stop = Assert.Single(plans[1].Items);
        Assert.Equal(Start.AddHours(3.5), stop.StartTime);
        Assert.Equal(Start.AddHours(5), stop.EndTime);
    }

    [Fact]
    public async Task Stub_pairs_a_promoted_stop_only_with_an_ordinary_alternative()
    {
        var plans = await new StubPlanService(new PlanCostService()).GeneratePlansAsync(
            Preferences(), [Promoted(1), Promoted(2), Promoted(3), Venue(4)], default);
        Assert.Equal(["1", "2,4"], plans.Select(PlanValidator.VenueKey));
    }

    [Fact]
    public async Task Stub_keeps_likes_first_and_trims_both_visits_in_a_promoted_pair()
    {
        var first = Promoted(1);
        first.OpeningHours[0].Opens = new(21, 0);
        var partner = Venue(2, opens: new(23, 30), closes: new(1, 0));
        var taste = TasteProfile.From([new RatedVenue(3, VenueCategory.Bar, true, Start)]);
        var preferences = Preferences() with { StartTime = Start.ToUniversalTime(), EndTime = End.ToUniversalTime() };
        var plans = await new StubPlanService(new PlanCostService()).GeneratePlansAsync(
            preferences, [first, partner, Venue(3)], taste, null, default);

        Assert.Equal(["3", "1,2"], plans.Select(PlanValidator.VenueKey));
        var items = plans[1].Items;
        Assert.Equal(Start.AddHours(1), items[0].StartTime);
        Assert.Equal(Start.AddHours(3.5), items[1].StartTime);
        Assert.Equal(Start.AddHours(5), items[1].EndTime);
        Assert.Equal(TimeSpan.Zero, items[1].EndTime.Offset);
    }

    [Fact]
    public async Task Stub_gives_no_boost_to_disliked_promotions_and_checks_the_partner_slot()
    {
        var early = Promoted(3);
        early.OpeningHours[0].Closes = new(22, 0);
        var taste = TasteProfile.From([new RatedVenue(3, VenueCategory.Bar, false, Start),
            new RatedVenue(5, VenueCategory.Bar, false, Start)]);
        var plans = await new StubPlanService(new PlanCostService()).GeneratePlansAsync(
            Preferences(), [Venue(1), Venue(2), early, Promoted(4)], taste, null, default);
        Assert.Equal(["1", "2,4"], plans.Select(PlanValidator.VenueKey));
    }
}
