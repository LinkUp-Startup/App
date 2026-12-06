using LinkUp.Api.Billing;
using LinkUp.Api.Options;
using System.ComponentModel.DataAnnotations;

namespace LinkUp.Api.Tests;

public sealed class StripeSignatureTests
{
    private const string Secret = "whsec_test_secret";
    private const string Payload = """{"id":"evt_1","type":"checkout.session.completed"}""";
    private static readonly DateTimeOffset Now = DateTimeOffset.FromUnixTimeSeconds(1_800_000_000);
    private static readonly TimeSpan Tolerance = TimeSpan.FromMinutes(5);

    private static string Header(long timestamp, string? signature = null) =>
        $"t={timestamp},v1={signature ?? StripeSignature.Sign(Payload, timestamp, Secret)}";

    [Fact]
    public void A_correctly_signed_recent_payload_is_valid()
    {
        Assert.True(StripeSignature.IsValid(Payload, Header(Now.ToUnixTimeSeconds()), Secret, Now, Tolerance));
        // Stripe sends several v1 signatures while a secret is being rolled; one match is enough.
        var t = Now.ToUnixTimeSeconds();
        Assert.True(StripeSignature.IsValid(
            Payload, $"t={t},v1=deadbeef,v1={StripeSignature.Sign(Payload, t, Secret)}", Secret, Now, Tolerance));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("t=abc,v1=00")]
    [InlineData("v1=00")]
    public void A_missing_or_malformed_header_is_invalid(string? header) =>
        Assert.False(StripeSignature.IsValid(Payload, header, Secret, Now, Tolerance));

    [Fact]
    public void A_changed_payload_or_another_secret_is_invalid()
    {
        var header = Header(Now.ToUnixTimeSeconds());
        Assert.False(StripeSignature.IsValid(Payload + " ", header, Secret, Now, Tolerance));
        Assert.False(StripeSignature.IsValid(Payload, header, "whsec_other", Now, Tolerance));
    }

    [Fact]
    public void An_old_signature_is_refused_so_it_cannot_be_replayed()
    {
        var old = Now.AddMinutes(-6).ToUnixTimeSeconds();
        Assert.False(StripeSignature.IsValid(Payload, Header(old), Secret, Now, Tolerance));
    }

    [Theory]
    [InlineData("sk_live_123", false)]
    [InlineData("sk_test_123", true)]
    [InlineData(null, true)]
    public void Only_test_mode_keys_are_allowed(string? key, bool valid)
    {
        var options = new StripeOptions { SecretKey = key };
        var results = new List<ValidationResult>();
        Assert.Equal(valid, Validator.TryValidateObject(options, new ValidationContext(options), results, validateAllProperties: true));
    }
}
