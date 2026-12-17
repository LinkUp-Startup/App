namespace LinkUp.Api.Data.Entities;

// A generated night plan: an ordered list of venues with estimated costs and distances
public sealed class Plan
{
    public Guid Id { get; set; }

    // Owner of a plan saved to the cloud (#88). Null when the plan is not tied to an account
    public Guid? UserId { get; set; }

    // The plan's id as the app knows it (the generated plan's id). Unique per account, not globally, so two
    // accounts can save the same plan, e.g. a shared one.
    public Guid? SourcePlanId { get; set; }

    // The group round the plan was generated in (#169). Null for plans saved to an account.
    public Guid? GroupPlanRoundId { get; set; }

    // Set when this is the copy a friend received (#207). A plan belongs to an account, a group round or a
    // friend's received plans: at most one of these three is set.
    public Guid? SentPlanId { get; set; }

    public required string Title { get; set; }
    public required string Summary { get; set; }
    public string? WeatherSummary { get; set; }

    // Null when the price of any stop is unknown
    public decimal? EstimatedCostPerPerson { get; set; }
    // For the whole group, null like the cost per person
    public decimal? EstimatedTotalCost { get; set; }
    public double TotalDistanceKm { get; set; }

    // Random token in the plan's public link (#152). Null until the owner shares the plan.
    public string? ShareToken { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    // Not ordered by EF: sort by PlanItem.Position when reading
    public List<PlanItem> Items { get; set; } = [];
}
