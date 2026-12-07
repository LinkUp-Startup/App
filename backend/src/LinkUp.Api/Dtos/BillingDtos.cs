namespace LinkUp.Api.Dtos;

/// <summary>Open <see cref="Url"/> in a browser to pay; Checkout sends the user to the website afterwards.</summary>
public sealed record CheckoutResponse(Uri Url);
