using LinkUp.Api.Dtos;

namespace LinkUp.Api.Services;

public interface IRouteService
{
    /// <summary>
    /// The walking route from each of the venues to the next, from the stored routes where there are any and from
    /// Google for the pairs not seen before. Only venues of the database are accepted, so the key can't be used
    /// to look up arbitrary places. With an origin (where the person is) it also gives the walk from there to the
    /// first stop, near enough to it, which is looked up but never stored.
    /// </summary>
    Task<RouteResult> GetWalkingRouteAsync(
        IReadOnlyList<int> venueIds, GeoPointDto? origin, CancellationToken cancellationToken);
}

public abstract record RouteResult
{
    public sealed record Done(IReadOnlyList<RouteLegDto> Legs, OriginLegDto? OriginLeg = null) : RouteResult;

    /// <summary>The request is not acceptable; <see cref="Errors"/> says what is wrong, per field.</summary>
    public sealed record Invalid(IReadOnlyDictionary<string, string[]> Errors) : RouteResult;

    /// <summary>A route could not be had now: no key, daily limit used up, or Google can't be reached.</summary>
    public sealed record Unavailable(string Reason) : RouteResult;
}
