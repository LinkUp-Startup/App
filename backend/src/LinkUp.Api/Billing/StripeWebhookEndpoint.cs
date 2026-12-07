using Microsoft.AspNetCore.HttpLogging;

namespace LinkUp.Api.Billing;

/// <summary>
/// POST /api/billing/webhook, called by Stripe. A minimal endpoint rather than a controller action: the signature
/// covers the exact bytes Stripe sent, so the body is read as raw text instead of being model-bound.
/// </summary>
public static class StripeWebhookEndpoint
{
    public static IEndpointRouteBuilder MapStripeWebhook(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/billing/webhook", HandleAsync)
            .AllowAnonymous()
            .ExcludeFromDescription()
            .WithHttpLogging(HttpLoggingFields.RequestMethod | HttpLoggingFields.RequestPath | HttpLoggingFields.ResponseStatusCode);
        return endpoints;
    }

    private static async Task<IResult> HandleAsync(
        HttpRequest request, IPremiumService premium, CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(request.Body);
        var payload = await reader.ReadToEndAsync(cancellationToken);

        return await premium.HandleWebhookAsync(payload, request.Headers["Stripe-Signature"], cancellationToken) switch
        {
            WebhookResult.Handled => Results.Ok(),
            WebhookResult.InvalidSignature => Results.BadRequest(),
            _ => Results.StatusCode(StatusCodes.Status503ServiceUnavailable),
        };
    }
}
