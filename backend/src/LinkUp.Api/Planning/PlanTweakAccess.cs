using System.IdentityModel.Tokens.Jwt;
using LinkUp.Api.Billing;
using LinkUp.Api.Dtos;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Planning;

/// <summary>
/// Changing plans is free once (#362): less walking, cheaper or something different. Changing them again is premium,
/// since every change is another AI request. Shared by the solo and group plan endpoints: a request that says the
/// plans were already changed gets 401 without a login and 403 from a free account, both with
/// <c>code: "premium_required"</c> and <c>feature: "plan_tweak"</c> so the app can offer premium.
/// </summary>
public static class PlanTweakAccess
{
    /// <summary>The changes a free person may make to one set of plans.</summary>
    public const int FreeTweaks = 1;

    public const string Feature = "plan_tweak";

    /// <returns>The error to return, or null when the request may go on.</returns>
    public static async Task<ActionResult?> DenyUnlessPremiumAsync(
        ControllerBase controller, GeneratePlansRequest request, IPremiumService premium,
        CancellationToken cancellationToken)
    {
        if (PlanTweak.From(request) is null || (request.TweaksUsed ?? 0) < FreeTweaks) return null;

        if (!Guid.TryParse(controller.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var userId))
            return PremiumRequired(controller, StatusCodes.Status401Unauthorized,
                "Log in with a premium account to keep changing your plans.");

        if (!await premium.IsPremiumAsync(userId, cancellationToken))
            return PremiumRequired(controller, StatusCodes.Status403Forbidden,
                "You can change your plans once. Upgrade to premium to keep changing them.");

        return null;
    }

    private static ObjectResult PremiumRequired(ControllerBase controller, int status, string detail)
    {
        var result = PremiumProblems.PremiumRequired(
            controller, status, "Changing plans again is a premium feature.", detail);
        ((ProblemDetails)result.Value!).Extensions["feature"] = Feature;
        return result;
    }
}
