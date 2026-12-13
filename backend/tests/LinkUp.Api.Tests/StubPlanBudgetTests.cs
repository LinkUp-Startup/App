using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using static LinkUp.Api.Tests.PlanTestData;

namespace LinkUp.Api.Tests;

public sealed class StubPlanBudgetTests
{
    [Fact]
    public async Task Stub_skips_unknown_or_over_budget_candidates_and_returns_only_affordable_plans()
    {
        var unknown = Venue(1);
        unknown.EntranceFee = null;
        var expensive = Venue(2);
        expensive.MinSpend = expensive.MaxSpend = 40m;
        var exact = Venue(3);
        exact.MinSpend = exact.MaxSpend = 30m;
        var below = Venue(4);
        below.MinSpend = below.MaxSpend = 15m;
        var service = new StubPlanService(new PlanCostService());

        var plans = await service.GeneratePlansAsync(Preferences(), [unknown, expensive, exact, below, Venue(5)], CancellationToken.None);

        // Ids are GUIDs, like the real generator's, so a stub plan can be saved to an account.
        Assert.All(plans, p => Assert.True(Guid.TryParse(p.Id, out _)));
        Assert.Equal(["3", "4"], plans.Select(p => p.Items[0].Venue.Id));
        Assert.Equal([30m, 15m], plans.Select(p => p.EstimatedCostPerPerson));
        Assert.All(plans, p => Assert.True(p.EstimatedCostPerPerson * 4 <= 30m * 4));
    }

    [Fact]
    public async Task Stub_returns_a_one_stop_plan_and_a_two_stop_plan_that_shares_the_night()
    {
        var preferences = Preferences();
        var service = new StubPlanService(new PlanCostService());

        var plans = await service.GeneratePlansAsync(preferences, [Venue(1), Venue(2), Venue(3)], CancellationToken.None);

        Assert.Equal([1, 2], plans.Select(p => p.Items.Count));
        var single = plans[0].Items[0];
        Assert.Equal(preferences.StartTime, single.StartTime);
        Assert.Equal(preferences.EndTime, single.EndTime);
        var (first, second) = (plans[1].Items[0], plans[1].Items[1]);
        Assert.Equal(["2", "3"], plans[1].Items.Select(i => i.Venue.Id));
        Assert.Equal(preferences.StartTime, first.StartTime);
        Assert.Equal(first.EndTime, second.StartTime);
        Assert.Equal(preferences.EndTime, second.EndTime);
        Assert.Equal(plans[1].Items.Sum(i => i.EstimatedCostPerPerson), plans[1].EstimatedCostPerPerson);
        Assert.Equal("Sample plan: no AI key is configured on the API.", plans[1].Summary);
    }

    [Fact]
    public async Task Stub_second_plan_is_a_single_stop_when_no_other_venue_fits_the_budget_with_it()
    {
        var lead = Venue(1);
        lead.MinSpend = lead.MaxSpend = 30m;
        var second = Venue(2);
        second.MinSpend = second.MaxSpend = 20m;
        var service = new StubPlanService(new PlanCostService());

        var plans = await service.GeneratePlansAsync(Preferences(), [lead, second], CancellationToken.None);

        Assert.Equal([1, 1], plans.Select(p => p.Items.Count));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Stub_never_returns_a_success_when_all_prices_are_unknown_or_over_budget(bool unknown)
    {
        var venue = Venue(1);
        venue.EntranceFee = unknown ? null : 31m;
        var service = new StubPlanService(new PlanCostService());

        await Assert.ThrowsAsync<PlanBudgetException>(() =>
            service.GeneratePlansAsync(Preferences(), [venue], CancellationToken.None));
    }

    [Fact]
    public async Task Stub_free_plan_is_valid_at_zero_budget()
    {
        var plans = await new StubPlanService(new PlanCostService()).GeneratePlansAsync(
            Preferences() with { BudgetPerPerson = 0m }, [Venue(1)], CancellationToken.None);

        Assert.Equal(0m, Assert.Single(plans).EstimatedCostPerPerson);
    }
}
