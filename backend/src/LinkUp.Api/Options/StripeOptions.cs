using System.ComponentModel.DataAnnotations;

namespace LinkUp.Api.Options;

/// <summary>
/// Stripe Checkout for premium, in test mode only: a live key is refused at startup. The keys are server secrets
/// (Stripe__SecretKey and Stripe__WebhookSecret in Dokploy) and never in the repository. Without them the checkout
/// endpoint answers 503 and the rest of the API works as before.
/// </summary>
public sealed class StripeOptions : IValidatableObject
{
    public const string SectionName = "Stripe";

    public string? SecretKey { get; init; }

    /// <summary>The signing secret of the webhook endpoint (whsec_...).</summary>
    public string? WebhookSecret { get; init; }

    [Required]
    public Uri BaseUrl { get; init; } = new("https://api.stripe.com/");

    /// <summary>Price of one premium period in cents.</summary>
    [Range(50, 100_000)]
    public long PriceCents { get; init; } = 399;

    [Required, RegularExpression("^[a-z]{3}$")]
    public string Currency { get; init; } = "eur";

    [Range(1, 366)]
    public int PremiumDays { get; init; } = 30;

    /// <summary>Where Checkout sends the user after paying or cancelling; "?status=paid" or "?status=cancelled" is added.</summary>
    [Required, Url]
    public string ReturnUrl { get; init; } = "https://linkup.th7bo.dev/premium";

    /// <summary>How old a webhook's signed timestamp may be, against replayed requests.</summary>
    [Range(1, 3600)]
    public int WebhookToleranceSeconds { get; init; } = 300;

    public bool IsConfigured => !string.IsNullOrWhiteSpace(SecretKey) && !string.IsNullOrWhiteSpace(WebhookSecret);

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (!string.IsNullOrWhiteSpace(SecretKey) && !SecretKey.StartsWith("sk_test_", StringComparison.Ordinal)
            && !SecretKey.StartsWith("rk_test_", StringComparison.Ordinal))
            yield return new ValidationResult("Only a Stripe test mode key is allowed.", [nameof(SecretKey)]);
    }
}
