using System.Text.Json.Serialization;

namespace LinkUp.Api.Dtos;

/// <summary>The stops of a plan, in order, as venue ids. The route goes from each one to the next.</summary>
public sealed record WalkingRouteRequest(
    // Required so a request that leaves it out gets a 400.
    [property: JsonRequired] IReadOnlyList<int> VenueIds);

/// <summary>The walk from one stop to the next.</summary>
public sealed record RouteLegDto(
    int FromVenueId,
    int ToVenueId,
    // Along the streets, not in a straight line
    int DistanceMeters,
    int DurationSeconds,
    // The path in the encoded polyline format of Google (precision 5): decode it to a list of points to draw
    string EncodedPolyline);

/// <summary>One leg for each pair of stops that follow each other, in order.</summary>
public sealed record WalkingRouteResponse(IReadOnlyList<RouteLegDto> Legs);
