using System.IdentityModel.Tokens.Jwt;
using LinkUp.Api.Dtos;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Controllers;

/// <summary>How the group liked the plan it chose (#416). Only the group's owner can see it.</summary>
[ApiController]
[Authorize]
[Route("api/groups/{groupId:guid}/rounds/{roundId:guid}/rating")]
public sealed class GroupRatingsController(IGroupRatingService ratings) : ControllerBase
{
    [HttpGet]
    [EndpointSummary("The group's average rating of the chosen plan")]
    [EndpointDescription(
        "From the likes and dislikes the members gave the stops of the plan the group chose (each on their own copy " +
        "of it): averageLiked is, for each member who rated, the share of the stops they rated that they liked, " +
        "averaged over those members, from 0 to 1, or null until someone has rated. ratedCount says how many " +
        "members rated; only members still in the group count. 403 for a member who isn't the owner, 404 when the " +
        "round doesn't exist, belongs to another group, or you are not a member, and 409 while the group has no " +
        "chosen plan.")]
    [ProducesResponseType<GroupRatingDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<GroupRatingDto>> Get(Guid groupId, Guid roundId, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();
        return await ratings.GetAsync(userId, groupId, roundId, cancellationToken) switch
        {
            GroupRatingResult.Done done => Ok(done.Rating),
            GroupRatingResult.NotTheOwner => Problem(
                statusCode: StatusCodes.Status403Forbidden, title: "Only the group's owner can see its rating."),
            GroupRatingResult.NoChosenPlan => Problem(
                statusCode: StatusCodes.Status409Conflict, title: "The group hasn't chosen a plan yet."),
            _ => Problem(statusCode: StatusCodes.Status404NotFound, title: "Round not found."),
        };
    }

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var id) ? id : null;
}
