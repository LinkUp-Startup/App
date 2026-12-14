using System.IdentityModel.Tokens.Jwt;
using LinkUp.Api.Dtos;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Controllers;

/// <summary>Who is going to the plan a group chose (#357). Only the group's members can see or answer.</summary>
[ApiController]
[Authorize]
[Route("api/groups/{groupId:guid}/rounds/{roundId:guid}/answers")]
public sealed class GroupAnswersController(IGroupAnswerService answers) : ControllerBase
{
    [HttpGet]
    [EndpointSummary("Who is going to the chosen plan")]
    [EndpointDescription(
        "Every member of the group with their answer: going, not going, or null when they haven't answered. " +
        "chosenPlanId is the plan the answers are about: the only winner once the owner has closed the vote. It is " +
        "null while the vote is open, after a tie and when nobody voted. Should the chosen plan change because a " +
        "member left, answers about the earlier plan no longer count. 404 when the round doesn't exist, belongs to " +
        "another group, or you are not a member.")]
    [ProducesResponseType<GroupAnswersDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<GroupAnswersDto>> Get(Guid groupId, Guid roundId, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();
        return await answers.GetAsync(userId, groupId, roundId, cancellationToken) is { } result
            ? Ok(result)
            : RoundNotFound();
    }

    [HttpPut("me")]
    [EndpointSummary("Say whether you are going, or change your answer")]
    [EndpointDescription(
        "One answer per member per round: answering again replaces it. Returns everyone's answers. 404 when the " +
        "round isn't found (as for the answers), 409 while the group has no chosen plan.")]
    [ProducesResponseType<GroupAnswersDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<GroupAnswersDto>> Answer(
        Guid groupId, Guid roundId, AnswerPlanRequest request, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();
        return await answers.AnswerAsync(userId, groupId, roundId, request.Going, cancellationToken) switch
        {
            AnswerResult.Done done => Ok(done.Answers),
            AnswerResult.NoChosenPlan => Problem(
                statusCode: StatusCodes.Status409Conflict, title: "The group hasn't chosen a plan yet."),
            _ => RoundNotFound(),
        };
    }

    private ObjectResult RoundNotFound() => Problem(statusCode: StatusCodes.Status404NotFound, title: "Round not found.");

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var id) ? id : null;
}
