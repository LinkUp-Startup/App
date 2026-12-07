using System.IdentityModel.Tokens.Jwt;
using LinkUp.Api.Billing;
using LinkUp.Api.Dtos;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Controllers;

[ApiController]
[Route("api/billing")]
public sealed class BillingController(IPremiumService premium) : ControllerBase
{
    /// <summary>Starts a Stripe Checkout (test mode) for one premium period. 503 when this server has no Stripe keys.</summary>
    [Authorize]
    [HttpPost("checkout")]
    [ProducesResponseType<CheckoutResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<CheckoutResponse>> Checkout(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var userId))
            return Unauthorized();

        return await premium.StartCheckoutAsync(userId, cancellationToken) switch
        {
            CheckoutResult.Started started => Ok(new CheckoutResponse(started.Url)),
            CheckoutResult.UserNotFound => Unauthorized(),
            _ => Problem(statusCode: StatusCodes.Status503ServiceUnavailable, title: "Payments are not available right now."),
        };
    }
}
