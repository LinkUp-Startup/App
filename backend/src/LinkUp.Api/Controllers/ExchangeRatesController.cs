using LinkUp.Api.Dtos;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace LinkUp.Api.Controllers;

/// <summary>Daily exchange rates for showing prices in another currency (#316). Public: the rates aren't personal.</summary>
[ApiController]
[Route("api/exchange-rates")]
public sealed class ExchangeRatesController(IExchangeRateService rates) : ControllerBase
{
    /// <summary>
    /// The latest rates per euro. Always 200: when the rate source is down this is the last stored set, and before
    /// the server has ever fetched any, only EUR (with a null date).
    /// </summary>
    [HttpGet]
    [ProducesResponseType<ExchangeRatesDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<ExchangeRatesDto>> Get(CancellationToken cancellationToken) =>
        Ok(await rates.GetRatesAsync(cancellationToken));
}
