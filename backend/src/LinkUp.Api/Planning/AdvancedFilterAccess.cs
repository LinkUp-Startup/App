using System.IdentityModel.Tokens.Jwt;
using LinkUp.Api.Billing;
using LinkUp.Api.Dtos;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Planning;

/// <summary>
/// The advanced filters are premium only (#304). Shared by the solo and group plan endpoints: a request that turns a
/// filter on gets 401 without a login and 403 from a free account, both with <c>code: "premium_required"</c> so the
/// app can offer premium. Requests without filters are never affected.
/// </summary>
public static class AdvancedFilterAccess
{
    public const string PremiumRequiredCode = "premium_required";

    /// <returns>The error to return, or null when the request may go on.</returns>
    public static async Task<ActionResult?> DenyUnlessPremiumAsync(
        ControllerBase controller, NightPreferencesDto preferences, IPremiumService premium,
        CancellationToken cancellationToken)
    {
        if (preferences.Filters?.HasAny() != true) return null;

        if (!Guid.TryParse(controller.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var userId))
            return PremiumRequired(controller, StatusCodes.Status401Unauthorized,
                "Log in with a premium account to use advanced filters.");

        if (!await premium.IsPremiumAsync(userId, cancellationToken))
            return PremiumRequired(controller, StatusCodes.Status403Forbidden,
                "Advanced filters are part of premium. Upgrade to filter on price level, indoor or outdoor, " +
                "dietary options and wheelchair access, or turn the filters off to plan without them.");

        return null;
    }

    private static ObjectResult PremiumRequired(ControllerBase controller, int status, string detail)
    {
        var problem = controller.ProblemDetailsFactory.CreateProblemDetails(
            controller.HttpContext, status, "Advanced filters are a premium feature.", detail: detail);
        problem.Extensions["code"] = PremiumRequiredCode;
        return new ObjectResult(problem) { StatusCode = status, ContentTypes = { "application/problem+json" } };
    }
}
