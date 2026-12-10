using System.IdentityModel.Tokens.Jwt;
using LinkUp.Api.Dtos;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Controllers;

/// <summary>Plans saved to the signed-in account, so they show up on every device (#88).</summary>
[ApiController]
[Authorize]
[Route("api/saved-plans")]
public sealed class SavedPlansController(ISavedPlanService savedPlans) : ControllerBase
{
    [HttpGet]
    [EndpointSummary("List the account's saved plans")]
    [ProducesResponseType<SavedPlansResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<SavedPlansResponse>> List(CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();
        return Ok(new SavedPlansResponse(await savedPlans.ListAsync(userId, cancellationToken)));
    }

    [HttpPut("{id:guid}")]
    [EndpointSummary("Save a plan to the account")]
    [EndpointDescription(
        "Idempotent: saving the same plan id again replaces it. Plan ids are per account, so another account " +
        "saving the same id gets its own copy. The venues are looked up in the database (400 for an unknown " +
        "venue); the body's plan id must match the URL. 401 when the account no longer exists. A free account " +
        "keeps up to 20 saved plans, premium has no limit (#308): saving a new plan beyond that is 409 with " +
        "code \"saved_plan_limit\" and the limit. Replacing a plan the account already has always works.")]
    [ProducesResponseType<SavedPlanDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SavedPlanDto>> Save(Guid id, PlanDto plan, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();

        return await savedPlans.SaveAsync(userId, id, plan, cancellationToken) switch
        {
            SavePlanResult.Saved saved => Ok(saved.Plan),
            SavePlanResult.Invalid invalid => ValidationProblem(new ValidationProblemDetails(
                invalid.Errors.ToDictionary(e => e.Key, e => e.Value))),
            SavePlanResult.LimitReached limit => LimitReached(limit.Limit),
            _ => Unauthorized(), // the account behind the token has been deleted
        };
    }

    /// <summary>A free account's saved plans are full (#308); <c>code</c> and <c>limit</c> let the app offer premium.</summary>
    private ObjectResult LimitReached(int limit)
    {
        var problem = ProblemDetailsFactory.CreateProblemDetails(HttpContext, StatusCodes.Status409Conflict,
            $"Free accounts can keep up to {limit} saved plans.",
            detail: "Delete a saved plan to save this one, or go premium to keep every plan.");
        problem.Extensions["code"] = "saved_plan_limit";
        problem.Extensions["limit"] = limit;
        return new ObjectResult(problem)
        {
            StatusCode = StatusCodes.Status409Conflict, ContentTypes = { "application/problem+json" },
        };
    }

    [HttpDelete("{id:guid}")]
    [EndpointSummary("Remove a plan from the account")]
    [EndpointDescription("204 whether or not the plan was saved, so a retry is harmless.")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();
        await savedPlans.DeleteAsync(userId, id, cancellationToken);
        return NoContent();
    }

    [HttpPost("{id:guid}/share")]
    [EndpointSummary("Share a saved plan")]
    [EndpointDescription(
        "Returns the plan's public link, which anyone can open on the website without an account. Sharing an " +
        "already shared plan returns the same link. 404 when the account has not saved the plan.")]
    [ProducesResponseType<ShareLinkDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ShareLinkDto>> Share(Guid id, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();

        return await savedPlans.ShareAsync(userId, id, cancellationToken) is { } url
            ? Ok(new ShareLinkDto(url))
            : Problem(statusCode: StatusCodes.Status404NotFound, title: "Save the plan before sharing it.");
    }

    [HttpPost("{id:guid}/send/{friendId:guid}")]
    [EndpointSummary("Send a saved plan to a friend")]
    [EndpointDescription(
        "The friend gets their own copy, with your name, in their received plans (#207). Sending the same plan " +
        "to the same friend again replaces their copy. 403 when the user is not your friend, 404 when you have " +
        "not saved the plan to your account.")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Send(
        Guid id, Guid friendId, [FromServices] IReceivedPlanService receivedPlans, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();

        return await receivedPlans.SendAsync(userId, id, friendId, cancellationToken) switch
        {
            SendPlanResult.Sent => NoContent(),
            SendPlanResult.NotAFriend => Problem(
                statusCode: StatusCodes.Status403Forbidden, title: "You can only send plans to your friends."),
            _ => Problem(statusCode: StatusCodes.Status404NotFound, title: "Save the plan before sending it."),
        };
    }

    [HttpDelete("{id:guid}/share")]
    [EndpointSummary("Stop sharing a saved plan")]
    [EndpointDescription("The link stops working. Sharing the plan again gives a new link. 204 whether or not the plan was shared.")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Unshare(Guid id, CancellationToken cancellationToken)
    {
        if (CurrentUserId() is not { } userId) return Unauthorized();
        await savedPlans.UnshareAsync(userId, id, cancellationToken);
        return NoContent();
    }

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var id) ? id : null;
}
