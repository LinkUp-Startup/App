using System.Globalization;
using System.Net.Http.Headers;
using System.Text.Json;
using LinkUp.Api.Options;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Billing;

public sealed record CheckoutSession(string Id, Uri Url);

/// <summary>The one Stripe call the API makes: start a Checkout session for a premium period.</summary>
public interface IStripeClient
{
    Task<CheckoutSession> CreatePremiumCheckoutAsync(Guid userId, string email, CancellationToken cancellationToken);
}

public sealed class StripeClient(HttpClient http, IOptions<StripeOptions> options) : IStripeClient
{
    public async Task<CheckoutSession> CreatePremiumCheckoutAsync(
        Guid userId, string email, CancellationToken cancellationToken)
    {
        var settings = options.Value;
        var returnUrl = settings.ReturnUrl.TrimEnd('/');
        var form = new Dictionary<string, string>
        {
            ["mode"] = "payment",
            ["client_reference_id"] = userId.ToString(),
            ["customer_email"] = email,
            ["line_items[0][quantity]"] = "1",
            ["line_items[0][price_data][currency]"] = settings.Currency,
            ["line_items[0][price_data][unit_amount]"] = settings.PriceCents.ToString(CultureInfo.InvariantCulture),
            ["line_items[0][price_data][product_data][name]"] = $"LinkUp Premium ({settings.PremiumDays} days)",
            ["success_url"] = $"{returnUrl}?status=paid",
            ["cancel_url"] = $"{returnUrl}?status=cancelled",
        };

        using var request = new HttpRequestMessage(HttpMethod.Post, "v1/checkout/sessions")
        {
            Content = new FormUrlEncodedContent(form),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", settings.SecretKey);
        using var response = await http.SendAsync(request, cancellationToken);
        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw new HttpRequestException(
                $"Stripe refused the Checkout session ({(int)response.StatusCode}).", null, response.StatusCode);

        using var json = JsonDocument.Parse(body);
        var root = json.RootElement;
        return new CheckoutSession(root.GetProperty("id").GetString()!, new Uri(root.GetProperty("url").GetString()!));
    }
}
