using System.IdentityModel.Tokens.Jwt;
using LinkUp.Api.Billing;
using LinkUp.Api.Dtos;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Planning;

/// <summary>
/// Changing plans (less walking, cheaper or something different) costs a change token, since every change is another
/// AI request (#362, #449). Shared by the solo and group plan endpoints.
/// <list type="bullet">
/// <item>An account spends one token of its monthly allowance per change (see <see cref="ChangeTokens"/>). With none
/// left the answer is 403: <c>code: "premium_required"</c> for a free account, so the app can offer premium, and
/// <c>code: "change_tokens_used_up"</c> for a premium account, whose tokens come back next month.</item>
/// <item>A guest has no tokens. The first change of a set of plans is free and the app counts them with
/// <c>tweaksUsed</c>: from the second one the answer is 401 with <c>code: "premium_required"</c>. That is a limit on
/// what the app offers, not on someone calling the API directly.</item>
/// </list>
/// Both problems carry <c>feature: "plan_tweak"</c>.
/// </summary>
public static class PlanTweakAccess
{
    /// <summary>The changes a guest may make to one set of plans.</summary>
    public const int GuestTweaks = 1;

    public const string Feature = "plan_tweak";

    public const string UsedUpCode = "change_tokens_used_up";

    /// <summary>
    /// What <see cref="AllowAsync"/> decided: the error to return, or nothing when the request may go on. When a token
    /// was taken, <see cref="SpentFor"/> is the account to give it back to if the plans can't be made.
    /// </summary>
    public sealed record Decision(ActionResult? Denied = null, Guid? SpentFor = null);

    public static async Task<Decision> AllowAsync(
        ControllerBase controller, GeneratePlansRequest request, IChangeTokenService tokens,
        CancellationToken cancellationToken)
    {
        if (PlanTweak.From(request) is null) return new Decision();

        if (!Guid.TryParse(controller.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var userId))
            return (request.TweaksUsed ?? 0) < GuestTweaks
                ? new Decision()
                : new Decision(PremiumRequired(controller, StatusCodes.Status401Unauthorized,
                    "Log in with a premium account to keep changing your plans."));

        return await tokens.SpendAsync(userId, cancellationToken) switch
        {
            SpendTokenResult.Spent => new Decision(SpentFor: userId),
            SpendTokenResult.NoneLeft { IsPremium: true } => new Decision(UsedUp(controller)),
            SpendTokenResult.NoneLeft => new Decision(PremiumRequired(controller, StatusCodes.Status403Forbidden,
                "You used your free change for this month. Upgrade to premium for " +
                $"{ChangeTokens.PremiumPerMonth} changes a month.")),
            _ => new Decision(PremiumRequired(controller, StatusCodes.Status401Unauthorized,
                "Log in again to change your plans.")),
        };
    }

    /// <summary>Gives the token back when the change failed, so the person doesn't pay for an error.</summary>
    public static Task RefundAsync(Decision decision, IChangeTokenService tokens, CancellationToken cancellationToken) =>
        decision.SpentFor is { } userId ? tokens.RefundAsync(userId, cancellationToken) : Task.CompletedTask;

    private static ObjectResult PremiumRequired(ControllerBase controller, int status, string detail)
    {
        var result = PremiumProblems.PremiumRequired(
            controller, status, "Changing plans again is a premium feature.", detail);
        ((ProblemDetails)result.Value!).Extensions["feature"] = Feature;
        return result;
    }

    private static ObjectResult UsedUp(ControllerBase controller)
    {
        var problem = controller.ProblemDetailsFactory.CreateProblemDetails(
            controller.HttpContext, StatusCodes.Status403Forbidden, "You used all your changes this month.",
            detail: "Your change tokens come back at the start of next month.");
        problem.Extensions["code"] = UsedUpCode;
        problem.Extensions["feature"] = Feature;
        return new ObjectResult(problem)
        {
            StatusCode = StatusCodes.Status403Forbidden, ContentTypes = { "application/problem+json" },
        };
    }
}
