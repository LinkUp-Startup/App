using System.IdentityModel.Tokens.Jwt;
using LinkUp.Api.Billing;
using LinkUp.Api.Dtos;
using LinkUp.Api.Services;
using LinkUp.Api.RateLimiting;
using LinkUp.Api.Planning;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Controllers;

[ApiController]
[Route("api/plans")]
public sealed class PlansController(PlanGenerator generator) : ControllerBase
{
    [HttpPost("generate")]
    [AiGeneration]
    [EndpointSummary("Generate 2-3 night plans")]
    [EndpointDescription(
        "Validates the preferences (400), filters the venue database (422 when too few venues match), lets the AI " +
        "combine the remaining venues into plans, and checks every plan against the database before returning " +
        "2 or 3 distinct plans. 502 when the AI is unavailable or returns fewer than 2 usable plans. Advanced " +
        "filters (preferences.filters) are premium only: 401 without a login, 403 for a free account, both with " +
        "code \"premium_required\". Changing plans (tweak) costs a change token: a free account gets 1 a month, a " +
        "premium account 15, and with none left the answer is 403 with feature \"plan_tweak\" and code " +
        "\"premium_required\" (free) or \"change_tokens_used_up\" (premium). A failed change gives the token back. " +
        "A guest has no tokens: the app counts the changes in tweaksUsed and from the second one the answer is 401.")]
    [ProducesResponseType<GeneratePlansResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<CandidateAvailabilityProblem>(StatusCodes.Status422UnprocessableEntity, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status502BadGateway, "application/problem+json")]
    public async Task<ActionResult<GeneratePlansResponse>> Generate(
        GeneratePlansRequest request, [FromServices] IPremiumService premium, [FromServices] ITasteService tastes,
        [FromServices] IChangeTokenService tokens, CancellationToken cancellationToken)
    {
        if (await AdvancedFilterAccess.DenyUnlessPremiumAsync(this, request.Preferences, premium, cancellationToken)
            is { } denied)
            return denied;
        var tweakAccess = await PlanTweakAccess.AllowAsync(this, request, tokens, cancellationToken);
        if (tweakAccess.Denied is { } tweakDenied) return tweakDenied;

        // A logged-in person gets plans that fit what they rated (#340); a guest has no ratings to go on.
        var taste = Guid.TryParse(User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var userId)
            ? await tastes.GetAsync(userId, cancellationToken)
            : null;
        PlanGenerationResult result;
        try
        {
            result = await generator.GenerateAsync(request.Preferences, taste, PlanTweak.From(request), cancellationToken);
        }
        catch
        {
            await PlanTweakAccess.RefundAsync(tweakAccess, tokens, CancellationToken.None);
            throw;
        }

        // A change that found nothing better still cost an AI request, so only a failure gives the token back.
        if (result is not PlanGenerationResult.Generated)
            await PlanTweakAccess.RefundAsync(tweakAccess, tokens, CancellationToken.None);
        return result is PlanGenerationResult.Generated generated
            ? Ok(new GeneratePlansResponse(
                generated.Plans, generated.NothingBetter ? true : null, generated.TradeOff ? true : null))
            : PlanGenerationResponses.Failure(this, result);
    }

    [HttpPost("swap-options")]
    [EndpointSummary("Alternatives for one stop of a plan")]
    [EndpointDescription(
        "Swap a stop (#229): returns up to 5 copies of the plan with one stop replaced by another venue of the " +
        "same activity that is open at that time, fits the budget (or costs no more than the stop it replaces when " +
        "no budget is sent) and is at most 2 km further out of the way. Costs and distances are recalculated from " +
        "the database. No AI call. 400 when the plan can't be read or a place in it no longer exists.")]
    [ProducesResponseType<SwapOptionsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests, "application/problem+json")]
    public async Task<ActionResult<SwapOptionsResponse>> SwapOptions(
        SwapOptionsRequest request, [FromServices] IPlanSwapService swaps, CancellationToken cancellationToken)
    {
        try
        {
            return Ok(new SwapOptionsResponse(await swaps.GetOptionsAsync(request, cancellationToken)));
        }
        catch (InvalidSwapException ex)
        {
            ModelState.AddModelError(ex.Field, ex.Message);
            return ValidationProblem(ModelState);
        }
    }
}
