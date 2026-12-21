using LinkUp.Api.Dtos;

namespace LinkUp.Api.Planning;

/// <summary>
/// A change the person asked for when they regenerate their plans (#361): what kind, the venues they already saw,
/// and what those plans cost and walked on average. The change is relative to what they saw, not to their
/// preferences: a cheaper plan costs less than the plans on their screen, whatever their budget is. It narrows the
/// venues before the AI sees them, tells the AI what to aim for, and decides which plans are shown.
/// </summary>
public sealed record PlanTweak(
    PlanTweakKind Kind, IReadOnlySet<int> AvoidVenueIds, decimal? ShownCostPerPerson = null, double? ShownWalkingKm = null)
{
    /// <summary>Cheaper plans aim at this share of the budget, and of the cost of the plans shown.</summary>
    public const decimal CheaperShare = 0.7m;

    /// <summary>Less walking aims at this share of the walk of the plans shown, but not below the minimum.</summary>
    public const double WalkingShare = 0.5;

    public const double MinWalkingTargetKm = 0.3;

    /// <summary>The measure a tweak does not change may get this much worse, so a small difference doesn't count.</summary>
    public const decimal CostSlack = 1.1m;

    public const double WalkingSlack = 1.1;
    public const double WalkingSlackKm = 0.1;

    /// <summary>True when the AI is given numbers to aim for and stay under: cheaper or less walking, with the plans shown known.</summary>
    public bool HasTargets =>
        Kind != PlanTweakKind.Different && (ShownCostPerPerson is not null || ShownWalkingKm is not null);

    /// <summary>The same tweak without the numbers: what to change, not by how much.</summary>
    public PlanTweak WithoutTargets() => this with { ShownCostPerPerson = null, ShownWalkingKm = null };

    /// <summary>What a cheaper plan should cost per person at most, when the plans shown are known.</summary>
    public decimal? CostTarget => ShownCostPerPerson is { } cost ? Math.Round(cost * CheaperShare, 2) : null;

    /// <summary>The most a plan may cost per person when the tweak is about walking, a little above what was shown.</summary>
    public decimal? CostLimit => ShownCostPerPerson is { } cost ? Math.Round(cost * CostSlack, 2) : null;

    /// <summary>The longest walk a plan may have when the tweak is about price, a little above what was shown.</summary>
    public double? WalkingLimit =>
        ShownWalkingKm is { } km ? Math.Round(Math.Max(km * WalkingSlack, km + WalkingSlackKm), 2) : null;

    /// <summary>What less walking should come to in km at most, when the plans shown are known.</summary>
    public double? WalkingTarget =>
        ShownWalkingKm is { } km ? Math.Max(MinWalkingTargetKm, Math.Round(km * WalkingShare, 1, MidpointRounding.AwayFromZero)) : null;

    /// <summary>Less walking narrows the distance from the start to this share.</summary>
    public const double LessWalkingShare = 0.5;

    /// <summary>The tweak of a request, or null when it asks for none.</summary>
    public static PlanTweak? From(GeneratePlansRequest request)
    {
        var avoid = (request.AvoidVenueIds ?? [])
            .Select(id => int.TryParse(id, out var number) ? number : (int?)null)
            .OfType<int>()
            .ToHashSet();
        if (request.Tweak is null && avoid.Count == 0) return null;
        return new PlanTweak(
            request.Tweak ?? PlanTweakKind.Different, avoid, request.ShownCostPerPerson, request.ShownWalkingKm);
    }

    /// <summary>
    /// The preferences the venues are filtered with: a lower budget for cheaper plans, a smaller distance from the
    /// start for less walking. The real preferences still decide what a valid plan is.
    /// </summary>
    public NightPreferencesDto NarrowedFor(NightPreferencesDto preferences) => Kind switch
    {
        PlanTweakKind.Cheaper => preferences with
        {
            BudgetPerPerson = Math.Round(preferences.BudgetPerPerson * CheaperShare),
        },
        PlanTweakKind.LessWalking when preferences.StartLocation is not null => preferences with
        {
            MaxDistanceKm = Math.Max(PreferenceRules.MinDistanceKm, preferences.MaxDistanceKm * LessWalkingShare),
        },
        _ => preferences,
    };

    /// <summary>
    /// The plans to show: the shortest walk or the lowest price first, and only those better than the plans the
    /// person saw without making the other measure worse (a cheaper plan walks no more, a plan with less walking
    /// costs no more). Even one better plan is shown, since it is what was asked for. When none is, the plans that
    /// improve what was asked for at the price of the other measure are shown, and
    /// <see cref="TweakedPlans.TradeOff"/> says so. When not even those exist, all are returned in order and
    /// <see cref="TweakedPlans.NothingBetter"/> says so: a tweak never leaves the person with nothing.
    /// </summary>
    public TweakedPlans Apply(IReadOnlyList<PlanDto> plans)
    {
        var ordered = Kind switch
        {
            PlanTweakKind.LessWalking => plans.OrderBy(p => p.TotalDistanceKm).ToList(),
            PlanTweakKind.Cheaper => plans.OrderBy(p => p.EstimatedCostPerPerson ?? decimal.MaxValue).ToList(),
            _ => plans.ToList(),
        };
        // First the plans that improve what was asked for, then those that also keep the other measure in check.
        var improved = Kind switch
        {
            PlanTweakKind.Cheaper when ShownCostPerPerson is { } cost =>
                ordered.Where(p => p.EstimatedCostPerPerson < cost).ToList(),
            PlanTweakKind.LessWalking when ShownWalkingKm is { } km => ordered.Where(p => p.TotalDistanceKm < km).ToList(),
            _ => null,
        };
        if (improved is null) return new TweakedPlans(ordered, false, false);
        var better = Kind == PlanTweakKind.Cheaper
            ? improved.Where(p => WalkingLimit is not { } limit || p.TotalDistanceKm <= limit).ToList()
            : improved.Where(p => CostLimit is not { } limit || p.EstimatedCostPerPerson <= limit).ToList();
        if (better.Count > 0) return new TweakedPlans(better, false, false);
        return improved.Count > 0 ? new TweakedPlans(improved, false, true) : new TweakedPlans(ordered, true, false);
    }
}

/// <summary>
/// Plans after a tweak. <paramref name="NothingBetter"/>: none beat the plans the person saw.
/// <paramref name="TradeOff"/>: they beat them at what was asked for, but the other measure is clearly worse.
/// </summary>
public sealed record TweakedPlans(IReadOnlyList<PlanDto> Plans, bool NothingBetter, bool TradeOff);
