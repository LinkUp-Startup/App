using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LinkUp.Api.Billing;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace LinkUp.Api.Tests;

/// <summary>Buying premium: POST /api/billing/checkout, then Stripe's webhook marks the account premium.</summary>
public sealed class PremiumEndpointTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private const string WebhookSecret = "whsec_test_linkup";

    private sealed class FakeStripe : IStripeClient
    {
        public List<(Guid UserId, string Email)> Calls { get; } = [];

        public Task<CheckoutSession> CreatePremiumCheckoutAsync(Guid userId, string email, CancellationToken cancellationToken)
        {
            lock (Calls) Calls.Add((userId, email));
            return Task.FromResult(new CheckoutSession("cs_test_1", new Uri("https://checkout.stripe.com/c/pay/cs_test_1")));
        }
    }

    private readonly FakeStripe _stripe = new();

    private WebApplicationFactory<Program> Configured(bool withKeys = true) => factory.WithWebHostBuilder(builder =>
    {
        if (withKeys)
        {
            builder.UseSetting("Stripe:SecretKey", "sk_test_linkup");
            builder.UseSetting("Stripe:WebhookSecret", WebhookSecret);
        }
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IStripeClient>();
            services.AddSingleton<IStripeClient>(_stripe);
        });
    });

    private static async Task<(HttpClient Client, Guid Id, string Email)> NewAccountAsync(WebApplicationFactory<Program> app)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var response = await app.CreateClient().PostAsJsonAsync("/api/auth/register", new
        {
            email, password = "correct-horse-battery", displayName = "Payer",
        });
        response.EnsureSuccessStatusCode();
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.False(body.RootElement.GetProperty("user").GetProperty("isPremium").GetBoolean());
        var client = app.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", body.RootElement.GetProperty("accessToken").GetString());
        return (client, body.RootElement.GetProperty("user").GetProperty("id").GetGuid(), email);
    }

    private static string CompletedEvent(Guid userId, string sessionId, string paymentStatus = "paid") => JsonSerializer.Serialize(new
    {
        id = $"evt_{Guid.NewGuid():N}",
        type = "checkout.session.completed",
        data = new
        {
            @object = new
            {
                id = sessionId, mode = "payment", payment_status = paymentStatus,
                client_reference_id = userId.ToString(), amount_total = 399, currency = "eur",
            },
        },
    });

    private static Task<HttpResponseMessage> SendWebhookAsync(
        WebApplicationFactory<Program> app, string payload, string? secret = WebhookSecret)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/billing/webhook")
        {
            Content = new StringContent(payload, Encoding.UTF8, "application/json"),
        };
        if (secret is not null)
        {
            var t = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            request.Headers.Add("Stripe-Signature", $"t={t},v1={StripeSignature.Sign(payload, t, secret)}");
        }
        return app.CreateClient().SendAsync(request);
    }

    private static async Task<JsonElement> MeAsync(HttpClient client)
    {
        using var me = JsonDocument.Parse(await client.GetStringAsync("/api/auth/me"));
        return me.RootElement.Clone();
    }

    [Fact]
    public async Task Checkout_returns_the_stripe_url_for_the_signed_in_account()
    {
        var app = Configured();
        var (client, id, email) = await NewAccountAsync(app);

        using var response = await client.PostAsync("/api/billing/checkout", null);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal("https://checkout.stripe.com/c/pay/cs_test_1", body.RootElement.GetProperty("url").GetString());
        Assert.Contains((id, email), _stripe.Calls);
    }

    [Fact]
    public async Task Checkout_needs_a_login_and_stripe_keys()
    {
        using var anonymous = Configured().CreateClient();
        using var unauthorized = await anonymous.PostAsync("/api/billing/checkout", null);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);

        var (client, _, _) = await NewAccountAsync(Configured(withKeys: false));
        using var unavailable = await client.PostAsync("/api/billing/checkout", null);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, unavailable.StatusCode);
    }

    [Fact]
    public async Task A_paid_checkout_makes_the_account_premium_once_even_if_stripe_sends_it_twice()
    {
        var app = Configured();
        var (client, id, _) = await NewAccountAsync(app);
        var payload = CompletedEvent(id, $"cs_test_{Guid.NewGuid():N}");

        using (var first = await SendWebhookAsync(app, payload)) Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var me = await MeAsync(client);
        Assert.True(me.GetProperty("isPremium").GetBoolean());
        var until = me.GetProperty("premiumUntil").GetDateTimeOffset();
        Assert.InRange(until, DateTimeOffset.UtcNow.AddDays(29.9), DateTimeOffset.UtcNow.AddDays(30.1));

        using (var again = await SendWebhookAsync(app, payload)) Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        Assert.Equal(until, (await MeAsync(client)).GetProperty("premiumUntil").GetDateTimeOffset());
        Assert.Equal(1, await factory.WithDbAsync(db => db.PremiumPurchases.CountAsync(p => p.UserId == id)));
    }

    [Fact]
    public async Task A_second_purchase_extends_premium_from_its_current_end()
    {
        var app = Configured();
        var (client, id, _) = await NewAccountAsync(app);

        (await SendWebhookAsync(app, CompletedEvent(id, $"cs_test_{Guid.NewGuid():N}"))).Dispose();
        var first = (await MeAsync(client)).GetProperty("premiumUntil").GetDateTimeOffset();
        (await SendWebhookAsync(app, CompletedEvent(id, $"cs_test_{Guid.NewGuid():N}"))).Dispose();

        Assert.Equal(first.AddDays(30), (await MeAsync(client)).GetProperty("premiumUntil").GetDateTimeOffset());
    }

    [Fact]
    public async Task Unsigned_wrongly_signed_or_unpaid_events_change_nothing()
    {
        var app = Configured();
        var (client, id, _) = await NewAccountAsync(app);

        using (var unsigned = await SendWebhookAsync(app, CompletedEvent(id, "cs_test_a"), secret: null))
            Assert.Equal(HttpStatusCode.BadRequest, unsigned.StatusCode);
        using (var forged = await SendWebhookAsync(app, CompletedEvent(id, "cs_test_b"), secret: "whsec_guess"))
            Assert.Equal(HttpStatusCode.BadRequest, forged.StatusCode);
        using (var unpaid = await SendWebhookAsync(app, CompletedEvent(id, "cs_test_c", paymentStatus: "unpaid")))
            Assert.Equal(HttpStatusCode.OK, unpaid.StatusCode);
        using (var other = await SendWebhookAsync(app, """{"id":"evt_x","type":"customer.created","data":{"object":{}}}"""))
            Assert.Equal(HttpStatusCode.OK, other.StatusCode);

        var me = await MeAsync(client);
        Assert.False(me.GetProperty("isPremium").GetBoolean());
        Assert.Equal(JsonValueKind.Null, me.GetProperty("premiumUntil").ValueKind);
    }
}
