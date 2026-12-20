using LinkUp.Api.Dtos;
using LinkUp.Api.RateLimiting;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Controllers;

/// <summary>
/// Walking routes between the stops of a plan, for the map in Tonight mode (#380). The app never holds the Google
/// key: it sends venue ids and gets the path back.
/// </summary>
[ApiController]
[Authorize]
[Route("api/routes")]
public sealed class RoutesController(IRouteService routes) : ControllerBase
{
    [HttpPost("walking")]
    [RouteLookup]
    [EndpointSummary("Walking routes between the stops of a plan")]
    [EndpointDescription(
        "Takes the venue ids of the stops in order (2 up to the configured maximum, default 8) and returns the " +
        "walking leg from each to the next: distance in metres, time in seconds and the path as a Google encoded " +
        "polyline. Routes already looked up are kept and cost nothing; new pairs are asked from Google, within a " +
        "daily limit. With an origin (the person's position) it also returns the walk from there to the first stop, " +
        "which is not stored; one stop is then enough, and an origin too far from it is refused. When that walk " +
        "can't be looked up the answer simply has no origin leg. 400 for fewer than 2 or too many stops (1 with an " +
        "origin), a stop that follows itself, a venue that doesn't exist or an origin that is out of range or too far " +
        "from the first stop. 503 when routes can't be looked up now (not set up, daily limit reached or Google unreachable): the " +
        "app should draw a straight line instead. Rate limited per account.")]
    [ProducesResponseType<WalkingRouteResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status503ServiceUnavailable, "application/problem+json")]
    public async Task<ActionResult<WalkingRouteResponse>> Walking(
        WalkingRouteRequest request, CancellationToken cancellationToken) =>
        await routes.GetWalkingRouteAsync(request.VenueIds, request.Origin, cancellationToken) switch
        {
            RouteResult.Done done => Ok(new WalkingRouteResponse(done.Legs, done.OriginLeg)),
            RouteResult.Invalid invalid => ValidationProblem(new ValidationProblemDetails(
                invalid.Errors.ToDictionary(e => e.Key, e => e.Value))),
            RouteResult.Unavailable unavailable => Problem(
                statusCode: StatusCodes.Status503ServiceUnavailable,
                title: "Walking routes are not available right now.",
                detail: unavailable.Reason),
            _ => Problem(),
        };
}
