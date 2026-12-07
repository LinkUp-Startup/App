namespace LinkUp.Api.Data.Entities;

/// <summary>
/// A paid Stripe Checkout session that gave an account premium. Keyed by the session, so Stripe sending the same
/// event twice never extends premium twice.
/// </summary>
public sealed class PremiumPurchase
{
    /// <summary>Stripe's Checkout session id (cs_test_...).</summary>
    public required string CheckoutSessionId { get; set; }

    public Guid UserId { get; set; }

    /// <summary>What was paid, in the currency's smallest unit (cents).</summary>
    public long AmountTotal { get; set; }

    public required string Currency { get; set; }

    public DateTimeOffset PaidAt { get; set; }

    /// <summary>The account's premium end after this purchase.</summary>
    public DateTimeOffset PremiumUntil { get; set; }
}
