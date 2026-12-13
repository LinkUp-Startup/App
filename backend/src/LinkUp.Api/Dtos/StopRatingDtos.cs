using System.Text.Json.Serialization;

namespace LinkUp.Api.Dtos;

/// <summary>A like or dislike for one stop of a saved plan.</summary>
public sealed record StopRatingInput(
    // The stop's 0-based position in the plan. Required so a request that leaves it out gets a 400.
    [property: JsonRequired] int Position,
    // True for a thumbs up, false for a thumbs down. Required for the same reason.
    [property: JsonRequired] bool Liked);

/// <summary>The stops to rate. Stops that aren't listed keep the rating they have, or none.</summary>
public sealed record RateStopsRequest([property: JsonRequired] IReadOnlyList<StopRatingInput> Ratings);

/// <summary>A rating the account gave to a stop of one of its saved plans.</summary>
public sealed record StopRatingDto(
    int Position,
    // The venue of that stop when it was rated
    int VenueId,
    bool Liked,
    // When the rating was last changed
    DateTimeOffset UpdatedAt);

/// <summary>The ratings of one saved plan, in the order of its stops. Stops without a rating are not listed.</summary>
public sealed record PlanRatingsResponse(IReadOnlyList<StopRatingDto> Ratings);
