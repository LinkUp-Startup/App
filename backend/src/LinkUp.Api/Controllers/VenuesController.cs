using LinkUp.Api.Dtos;
using LinkUp.Api.Options;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Controllers;

[ApiController]
[Route("api/venues")]
public sealed class VenuesController(IVenueService venueService) : ControllerBase
{
    [HttpGet]
    [ProducesResponseType<IReadOnlyList<VenueDetailsDto>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<VenueDetailsDto>>> GetAll(CancellationToken cancellationToken) =>
        Ok(await venueService.GetAllAsync(cancellationToken));

    [HttpGet("{id:int}")]
    [ProducesResponseType<VenueDetailsDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<VenueDetailsDto>> GetById(int id, CancellationToken cancellationToken)
    {
        var venue = await venueService.GetByIdAsync(id, cancellationToken);
        if (venue is null)
            return Problem(statusCode: StatusCodes.Status404NotFound, title: $"Venue {id} not found.");

        return Ok(venue);
    }

    [HttpGet("{id:int}/photo")]
    [EndpointSummary("The photo of a venue")]
    [EndpointDescription(
        "Redirects (302) to a picture of the venue on Google's servers (#411), found with the Google Places API on " +
        "every request; nothing is stored because Google's terms don't allow it, so the app should use this address " +
        "as the image source and cache it. The photographer is in the X-Photo-Credit header. 404 when the venue " +
        "has no photo or does not exist, and the app shows a placeholder. 503 when the daily limit of lookups is " +
        "used up or Google can't be reached; the next request tries again.")]
    [ProducesResponseType(StatusCodes.Status302Found)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status503ServiceUnavailable)]
    public async Task<IActionResult> GetPhoto(
        int id, [FromServices] IVenuePhotoService photos, [FromServices] IOptions<PlacesOptions> places,
        CancellationToken cancellationToken)
    {
        switch (await photos.GetAsync(id, cancellationToken))
        {
            case VenuePhotoResult.Found found:
                Response.Headers.CacheControl = $"public, max-age={places.Value.RedirectCacheMinutes * 60}";
                if (found.Credit is { Length: > 0 } credit)
                    Response.Headers["X-Photo-Credit"] = Uri.EscapeDataString(credit);
                return Redirect(found.Url.AbsoluteUri);
            case VenuePhotoResult.Unavailable:
                return Problem(statusCode: StatusCodes.Status503ServiceUnavailable, title: "The photo is not available right now.");
            case VenuePhotoResult.UnknownVenue:
                return Problem(statusCode: StatusCodes.Status404NotFound, title: $"Venue {id} not found.");
            default:
                return Problem(statusCode: StatusCodes.Status404NotFound, title: $"Venue {id} has no photo.");
        }
    }
}