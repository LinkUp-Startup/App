using System.IdentityModel.Tokens.Jwt;
using LinkUp.Api.Dtos;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Controllers;

/// <summary>
/// The thumbs up or down for the stops of a saved plan, given the day after the night (#338). Only the account that
/// saved the plan can rate it, and only that account can see the ratings.
/// </summary>
[ApiController]
[Authorize]
[Route("api/saved-plans/{id:guid}/ratings")]
public sealed class StopRatingsController(IStopRatingService ratings) : ControllerBase
{
    [HttpGet]
    [EndpointSummary("The ratings of a saved plan")]
    [EndpointDescription(
        "The like or dislike given to each stop of the plan, in stop order. Stops that weren't rated are not " +
        "listed. 404 when the account has not saved the plan.")]
    [ProducesResponseType<PlanRatingsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<PlanRatingsResponse>> List(Guid id, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();
        return ToResponse(await ratings.ListAsync(userId, id, cancellationToken));
    }

    [HttpPut]
    [EndpointSummary("Rate the stops of a saved plan")]
    [EndpointDescription(
        "Likes or dislikes the listed stops (position is the stop's place in the plan, starting at 0). Rating a " +
        "stop again changes its rating; stops that aren't listed keep theirs, so the app can rate a few at a time or " +
        "skip some. The venue of each stop comes from the saved plan. Returns all the plan's ratings. 400 for a " +
        "stop the plan doesn't have, a stop listed twice, or no or too many stops; 404 when the account has not " +
        "saved the plan.")]
    [ProducesResponseType<PlanRatingsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<PlanRatingsResponse>> Rate(
        Guid id, RateStopsRequest request, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();
        return ToResponse(await ratings.RateAsync(userId, id, request.Ratings, cancellationToken));
    }

    [HttpDelete("{position:int:min(0)}")]
    [EndpointSummary("Remove the rating of a stop")]
    [EndpointDescription("204 whether or not the stop was rated, so a retry is harmless.")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Clear(Guid id, int position, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();
        await ratings.ClearAsync(userId, id, position, cancellationToken);
        return NoContent();
    }

    private ActionResult<PlanRatingsResponse> ToResponse(RatingsResult result) => result switch
    {
        RatingsResult.Done done => Ok(new PlanRatingsResponse(done.Ratings)),
        RatingsResult.Invalid invalid => ValidationProblem(new ValidationProblemDetails(
            invalid.Errors.ToDictionary(e => e.Key, e => e.Value))),
        _ => Problem(statusCode: StatusCodes.Status404NotFound, title: "Save the plan before rating it."),
    };

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var id) ? id : null;
}
