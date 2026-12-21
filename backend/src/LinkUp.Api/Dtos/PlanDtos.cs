using System.ComponentModel.DataAnnotations;
using LinkUp.Api.Planning;
using System.Text.Json.Serialization;

namespace LinkUp.Api.Dtos;

/// <summary>What a person can ask for when the plans they got are not quite right (#361).</summary>
public enum PlanTweakKind
{
    /// <summary>A shorter walk between the stops.</summary>
    LessWalking,

    /// <summary>A lower price: venues that cost clearly less than the budget.</summary>
    Cheaper,

    /// <summary>Other places than the ones already shown.</summary>
    Different,
}

/// <param name="Tweak">
/// Set when the person asks for new plans with a change (#361): less walking, cheaper, or something different.
/// A tweak never turns a request that works into an error: when too few venues are left after it is applied,
/// the request is planned as it was.
/// </param>
/// <param name="AvoidVenueIds">
/// The venues of the plans the person already saw. New plans leave them out when enough other venues remain.
/// Ids that are not numbers are ignored. Sent without a tweak, it is the same as asking for something different.
/// </param>
/// <param name="ShownCostPerPerson">
/// The average estimated cost per person of the plans the person saw. Cheaper plans must beat it.
/// </param>
/// <param name="ShownWalkingKm">
/// The average walk of the plans the person saw, in km. Plans with less walking must beat it.
/// </param>
/// <param name="TweaksUsed">
/// How many times a guest already changed these plans (#362). A guest's first change is free and changing them again
/// needs an account: 401 with <c>code: "premium_required"</c>. Counted by the app, so it limits what the app offers,
/// not what someone calling the API directly can do. Ignored for a logged in account, whose changes cost the change
/// tokens it has this month (#449).
/// </param>
public sealed record GeneratePlansRequest(
    NightPreferencesDto Preferences,
    PlanTweakKind? Tweak = null,
    [MaxLength(30)] IReadOnlyList<string>? AvoidVenueIds = null,
    [Range(0, 100000)] decimal? ShownCostPerPerson = null,
    [Range(0, 1000)] double? ShownWalkingKm = null,
    [Range(0, 1000)] int? TweaksUsed = null);

/// <param name="NothingBetter">
/// True when the person asked for cheaper plans or less walking and no plan beat the plans they saw. The plans are
/// the best found, or none at all when nothing the AI made fits: the app keeps the plans it has. Left out otherwise.
/// </param>
/// <param name="TradeOff">
/// True when the plans beat the plans the person saw at what they asked for, but the other measure is clearly worse:
/// less walking at a higher price, or a lower price with more walking. Left out otherwise.
/// </param>
public sealed record GeneratePlansResponse(
    IReadOnlyList<PlanDto> Plans,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] bool? NothingBetter = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] bool? TradeOff = null);

public sealed record PlanDto(
    string Id,
    string Title,
    string Summary,
    IReadOnlyList<PlanItemDto> Items,
    // Null when the price of any stop is unknown (see docs/venue-prices.md).
    decimal? EstimatedCostPerPerson,
    // For the whole group: the cost per person times the group size. Null like the cost per person.
    decimal? EstimatedTotalCost,
    // Required so a save that leaves it out gets a 400 instead of silently storing 0.
    [property: JsonRequired] double TotalDistanceKm)
{
    // Display snapshot for this schedule. Older plans and unavailable forecasts have no line.
    [MaxLength(PlanWeather.MaxLength)]
    public string? WeatherSummary { get; init; }
}

public sealed record PlanItemDto(
    VenueDto Venue,
    DateTimeOffset StartTime,
    DateTimeOffset EndTime,
    // Entrance fee plus typical spend; null when the venue's price is unknown.
    decimal? EstimatedCostPerPerson,
    // From the previous stop, or from the start location for the first stop (0 without one).
    double DistanceKm);

public sealed record VenueDto(
    string Id,
    string Name,
    Activity Category,
    string Address,
    double Latitude,
    double Longitude,
    int? PriceLevel)
{
    // Older plans can omit this. The server reads it from the venue on every response.
    public bool IsPromoted { get; init; }
}

/// <summary>Replace one stop of a plan (#229). The plan comes from the app; everything else from the database.</summary>
public sealed record SwapOptionsRequest(
    [property: JsonRequired] PlanDto Plan,
    [property: JsonRequired] [Range(0, PlanValidator.MaxStops - 1)] int StopIndex,
    // Known on the results screen: the whole plan must then stay within it. Without it, an alternative
    // costs at most what the stop it replaces costs.
    [Range(typeof(decimal), PreferenceRules.MinBudget, PreferenceRules.MaxBudget)] decimal? BudgetPerPerson = null,
    // For the group total; without it the group size is worked out from the plan's own totals.
    [Range(PreferenceRules.MinGroupSize, PreferenceRules.MaxGroupSize)] int? GroupSize = null,
    // Where the group starts, for the distance to the first stop.
    GeoPointDto? StartLocation = null);

/// <summary>The plan with the stop replaced, once per alternative venue, closest first.</summary>
public sealed record SwapOptionsResponse(IReadOnlyList<PlanDto> Options);
