using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Billing;

/// <summary>
/// The error for a premium feature used without premium: problem details with <c>code: "premium_required"</c>, so the
/// app can offer premium. Used by the advanced filters (#304) and the currency setting (#317).
/// </summary>
public static class PremiumProblems
{
    public const string PremiumRequiredCode = "premium_required";

    public static ObjectResult PremiumRequired(ControllerBase controller, int status, string title, string detail)
    {
        var problem = controller.ProblemDetailsFactory.CreateProblemDetails(
            controller.HttpContext, status, title, detail: detail);
        problem.Extensions["code"] = PremiumRequiredCode;
        return new ObjectResult(problem) { StatusCode = status, ContentTypes = { "application/problem+json" } };
    }
}
