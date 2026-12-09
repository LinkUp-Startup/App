using System.Text.Json;
using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Options;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;

namespace LinkUp.Api.Billing;

public abstract record CheckoutResult
{
    public sealed record Started(Uri Url) : CheckoutResult;

    /// <summary>No Stripe keys on this server.</summary>
    public sealed record NotConfigured : CheckoutResult;

    public sealed record UserNotFound : CheckoutResult;
}

public enum WebhookResult
{
    Handled,
    InvalidSignature,
    NotConfigured,
}

/// <summary>
/// Premium is bought in periods (30 days by default) through Stripe Checkout. Paying extends premium from its
/// current end, or from now when it has run out.
/// </summary>
public interface IPremiumService
{
    Task<CheckoutResult> StartCheckoutAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>True while the account's premium hasn't run out. False for an unknown account.</summary>
    Task<bool> IsPremiumAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Handles a Stripe webhook. Events other than a paid Checkout session are accepted and ignored.</summary>
    Task<WebhookResult> HandleWebhookAsync(string payload, string? signature, CancellationToken cancellationToken);
}

public sealed class PremiumService(
    AppDbContext db, IStripeClient stripe, IOptions<StripeOptions> options, TimeProvider time,
    ILogger<PremiumService> logger) : IPremiumService
{
    private const string UniqueViolation = "23505";

    public async Task<bool> IsPremiumAsync(Guid userId, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        return await db.Users.AnyAsync(u => u.Id == userId && u.PremiumUntil > now, cancellationToken);
    }

    public async Task<CheckoutResult> StartCheckoutAsync(Guid userId, CancellationToken cancellationToken)
    {
        if (!options.Value.IsConfigured) return new CheckoutResult.NotConfigured();

        var email = await db.Users.Where(u => u.Id == userId).Select(u => u.Email).SingleOrDefaultAsync(cancellationToken);
        if (email is null) return new CheckoutResult.UserNotFound();

        var session = await stripe.CreatePremiumCheckoutAsync(userId, email, cancellationToken);
        return new CheckoutResult.Started(session.Url);
    }

    public async Task<WebhookResult> HandleWebhookAsync(
        string payload, string? signature, CancellationToken cancellationToken)
    {
        var settings = options.Value;
        if (!settings.IsConfigured) return WebhookResult.NotConfigured;
        if (!StripeSignature.IsValid(payload, signature, settings.WebhookSecret!, time.GetUtcNow(),
                TimeSpan.FromSeconds(settings.WebhookToleranceSeconds)))
            return WebhookResult.InvalidSignature;

        using var json = JsonDocument.Parse(payload);
        var root = json.RootElement;
        if (root.GetProperty("type").GetString() != "checkout.session.completed") return WebhookResult.Handled;

        var session = root.GetProperty("data").GetProperty("object");
        if (Text(session, "payment_status") != "paid" || Text(session, "mode") != "payment"
            || !Guid.TryParse(Text(session, "client_reference_id"), out var userId))
            return WebhookResult.Handled;

        await GrantAsync(
            session.GetProperty("id").GetString()!, userId,
            session.TryGetProperty("amount_total", out var amount) && amount.ValueKind == JsonValueKind.Number ? amount.GetInt64() : 0,
            Text(session, "currency") ?? settings.Currency,
            cancellationToken);
        return WebhookResult.Handled;
    }

    private async Task GrantAsync(
        string sessionId, Guid userId, long amountTotal, string currency, CancellationToken cancellationToken)
    {
        // Stripe retries an event until it gets a 2xx, and may send it more than once.
        if (await db.PremiumPurchases.AnyAsync(p => p.CheckoutSessionId == sessionId, cancellationToken)) return;

        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user is null)
        {
            logger.LogWarning("Checkout session {SessionId} was paid for an account that no longer exists.", sessionId);
            return;
        }

        var now = time.GetUtcNow();
        var from = user.PremiumUntil > now ? user.PremiumUntil.Value : now;
        user.PremiumUntil = from.AddDays(options.Value.PremiumDays);
        db.PremiumPurchases.Add(new PremiumPurchase
        {
            CheckoutSessionId = sessionId,
            UserId = userId,
            AmountTotal = amountTotal,
            Currency = currency,
            PaidAt = now,
            PremiumUntil = user.PremiumUntil.Value,
        });

        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: UniqueViolation })
        {
            // The same event was handled at the same moment; that one counted, and this one changed nothing.
        }
    }

    private static string? Text(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
}
