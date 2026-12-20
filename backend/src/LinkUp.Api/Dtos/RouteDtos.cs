using System.Text.Json.Serialization;

namespace LinkUp.Api.Dtos;

/// <summary>The stops of a plan, in order, as venue ids. The route goes from each one to the next.</summary>
public sealed record WalkingRouteRequest(
    // Required so a request that leaves it out gets a 400.
    [property: JsonRequired] IReadOnlyList<int> VenueIds,
    // Where the person is. Optional: with it the answer also has the walk from here to the first stop, and a
    // single stop is enough.
    GeoPointDto? Origin = null);

/// <summary>The walk from one stop to the next.</summary>
public sealed record RouteLegDto(
    int FromVenueId,
    int ToVenueId,
    // Along the streets, not in a straight line
    int DistanceMeters,
    int DurationSeconds,
    // The path in the encoded polyline format of Google (precision 5): decode it to a list of points to draw
    string EncodedPolyline);

/// <summary>The walk from the position the request named to the first stop.</summary>
public sealed record OriginLegDto(
    int ToVenueId,
    int DistanceMeters,
    int DurationSeconds,
    string EncodedPolyline);

/// <param name="Legs">One leg for each pair of stops that follow each other, in order.</param>
/// <param name="OriginLeg">
/// The walk from the requested position to the first stop. Missing when no position was sent, or when that walk
/// couldn't be looked up now: the stops' own legs are still there.
/// </param>
public sealed record WalkingRouteResponse(IReadOnlyList<RouteLegDto> Legs, OriginLegDto? OriginLeg = null);
