using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using LinkUp.Api.Ai;
using LinkUp.Api.Billing;
using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Middleware;
using Microsoft.AspNetCore.HttpLogging;
using Microsoft.AspNetCore.Identity;
using LinkUp.Api.OpenApi;
using LinkUp.Api.Options;
using LinkUp.Api.Planning;
using LinkUp.Api.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using System.Text;
using LinkUp.Api.Services;
using Microsoft.EntityFrameworkCore;
using LinkUp.Api.Data.Seed;

var builder = WebApplication.CreateBuilder(args);

// Errors, traces and logs go to Sentry (project linkup-api) when Sentry:Dsn is set: appsettings.Production.json
// sets it for the server; local runs and tests leave it empty, so Sentry stays off there.
// Unhandled errors reach it through the error log in ExceptionHandlingMiddleware.
builder.WebHost.UseSentry(options =>
{
    options.Environment = builder.Environment.EnvironmentName.ToLowerInvariant();
    // No personal data: no IP addresses, user names, cookies or request bodies.
    options.SendDefaultPii = false;
    options.MaxRequestBodySize = Sentry.Extensibility.RequestSize.None;
    options.EnableLogs = true;
    // Every request traced while developing, 10% on the server.
    options.TracesSampleRate = builder.Environment.IsProduction() ? 0.1 : 1.0;
});

var corsOptions = builder.Configuration.GetSection(CorsOptions.SectionName).Get<CorsOptions>() ?? new CorsOptions();

var enumConverter = new JsonStringEnumConverter(JsonNamingPolicy.CamelCase);
// Strict numbers: reject "30" for a number field, and document numbers as plain numbers in OpenAPI.
builder.Services.AddControllers().AddJsonOptions(options =>
{
    options.JsonSerializerOptions.Converters.Add(enumConverter);
    options.JsonSerializerOptions.NumberHandling = JsonNumberHandling.Strict;
});
// The OpenAPI generator reads the minimal-API options, so register the converter there too to document enums as strings.
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.Converters.Add(enumConverter);
    options.SerializerOptions.NumberHandling = JsonNumberHandling.Strict;
});
builder.Services.AddOpenApi(options => options.AddBearerSecurity());
builder.Services.AddHttpLogging(options =>
{
    // Method, path and status for every request.
    options.LoggingFields = HttpLoggingFields.RequestMethod | HttpLoggingFields.RequestPath
        | HttpLoggingFields.ResponseStatusCode;
    // Request bodies only while developing locally (issue #26: see submitted forms). They contain personal data,
    // such as the start location and notes, so they are never logged on a server. Auth endpoints opt out anyway.
    if (builder.Environment.IsDevelopment())
    {
        options.LoggingFields |= HttpLoggingFields.RequestBody;
        options.RequestBodyLogLimit = 4096;
        options.MediaTypeOptions.AddText("application/json");
    }
});
// Local: appsettings.Development.json, or user-secrets to override it. Server: the ConnectionStrings__Default
// environment variable. Both Npgsql (Host=...;) and postgres:// URL formats are accepted.
// Build-time OpenAPI generation (shared/openapi.json) runs this file without configuration and never touches
// the database, so it is allowed to start without a connection string.
var isOpenApiGeneration = Assembly.GetEntryAssembly()?.GetName().Name == "GetDocument.Insider";
var connectionString = PostgresConnectionString.Resolve(
    builder.Configuration.GetConnectionString("Default"), allowMissing: isOpenApiGeneration);
builder.Services.AddDbContext<AppDbContext>(options => options
    .UseNpgsql(connectionString)
    // Inserts the curated venues whenever migrations run
    .UseSeeding((context, _) => VenueSeeder.Seed(context))
    .UseAsyncSeeding((context, _, cancellationToken) => VenueSeeder.SeedAsync(context, cancellationToken)));
builder.Services.AddHealthChecks().AddDbContextCheck<AppDbContext>("database");

builder.Services.Configure<DatabaseOptions>(builder.Configuration.GetSection(DatabaseOptions.SectionName));
builder.Services.AddOptions<SharingOptions>()
    .Bind(builder.Configuration.GetSection(SharingOptions.SectionName))
    .ValidateDataAnnotations()
    .ValidateOnStart();
builder.Services.AddOptions<PlanGenerationOptions>()
    .Bind(builder.Configuration.GetSection(PlanGenerationOptions.SectionName))
    .ValidateDataAnnotations()
    .ValidateOnStart();
builder.Services.AddAiClient(builder.Configuration);
// Plans come from the AI when a key is configured. Without one a stub keeps local development and tests working.
var aiConfigured = builder.Configuration.GetSection(AiOptions.SectionName).Get<AiOptions>()?.IsConfigured == true;
if (aiConfigured)
    builder.Services.AddScoped<IPlanService, AiPlanService>();
else
    builder.Services.AddScoped<IPlanService, StubPlanService>();
builder.Services.AddSingleton<IPasswordHasher<User>, PasswordHasher<User>>();
builder.Services.AddScoped<IAuthService, AuthService>();
builder.Services.AddScoped<ISavedPlanService, SavedPlanService>();
builder.Services.AddScoped<IFriendService, FriendService>();
builder.Services.AddScoped<IGroupService, GroupService>();
builder.Services.AddScoped<IGroupVoteService, GroupVoteService>();
builder.Services.AddScoped<IGroupAnswerService, GroupAnswerService>();
builder.Services.AddScoped<IGroupRatingService, GroupRatingService>();
builder.Services.AddScoped<IReceivedPlanService, ReceivedPlanService>();
builder.Services.AddScoped<IStopRatingService, StopRatingService>();
builder.Services.AddScoped<ITasteService, TasteService>();
builder.Services.AddScoped<IUserPreferencesService, UserPreferencesService>();
builder.Services.AddScoped<IVenueService, VenueService>();
builder.Services.AddScoped<IVenueFilteringService, VenueFilteringService>();
builder.Services.AddScoped<PlanGenerator>();
builder.Services.AddScoped<IChangeTokenService, ChangeTokenService>();
builder.Services.AddSingleton<IPlanCostService, PlanCostService>();
builder.Services.AddScoped<IPlanSwapService, PlanSwapService>();
builder.Services.AddScoped<IGroupPlanSwapService, GroupPlanSwapService>();
builder.Services.AddBilling(builder.Configuration);

// Daily exchange rates (#316), cached in memory and the database. Fetched only when a request needs fresh ones.
builder.Services.AddOptions<ExchangeRateOptions>()
    .Bind(builder.Configuration.GetSection(ExchangeRateOptions.SectionName))
    .ValidateDataAnnotations()
    .ValidateOnStart();
builder.Services.AddHttpClient<IExchangeRateSource, FrankfurterRateSource>((provider, client) =>
{
    var settings = provider.GetRequiredService<IOptions<ExchangeRateOptions>>().Value;
    client.BaseAddress = settings.BaseUrl;
    client.Timeout = TimeSpan.FromSeconds(settings.TimeoutSeconds);
});
// Singleton: it holds the in-memory cache.
builder.Services.AddSingleton<IExchangeRateService, ExchangeRateService>();

// Walking routes between stops (#380) from the Google Routes API, kept in the database. The key (Routes__ApiKey) is
// optional: without it only stored routes are served.
builder.Services.AddOptions<RoutesOptions>()
    .Bind(builder.Configuration.GetSection(RoutesOptions.SectionName))
    .ValidateDataAnnotations()
    .ValidateOnStart();
builder.Services.AddHttpClient<IRouteSource, GoogleRouteSource>((provider, client) =>
{
    var settings = provider.GetRequiredService<IOptions<RoutesOptions>>().Value;
    client.BaseAddress = settings.BaseUrl;
    client.Timeout = TimeSpan.FromSeconds(settings.TimeoutSeconds);
});
builder.Services.AddSingleton<RouteLookupMemory>();
builder.Services.AddScoped<IRouteService, RouteService>();

// Venue photos (#411) from the Google Places API, never stored (Google's terms): the endpoint looks the venue up and
// redirects to Google's link. The key (Places__ApiKey) is optional: without it no venue has a photo.
builder.Services.AddOptions<PlacesOptions>()
    .Bind(builder.Configuration.GetSection(PlacesOptions.SectionName))
    .ValidateDataAnnotations()
    .ValidateOnStart();
builder.Services.AddHttpClient<IPhotoSource, GooglePhotoSource>((provider, client) =>
{
    var settings = provider.GetRequiredService<IOptions<PlacesOptions>>().Value;
    client.BaseAddress = settings.BaseUrl;
    client.Timeout = TimeSpan.FromSeconds(settings.TimeoutSeconds);
});
builder.Services.AddSingleton<PhotoLookupMemory>();
builder.Services.AddScoped<IVenuePhotoService, VenuePhotoService>();

builder.Services.AddOptions<WeatherOptions>()
    .Bind(builder.Configuration.GetSection(WeatherOptions.SectionName))
    .ValidateDataAnnotations()
    .Validate(o => o.BaseUrl.IsAbsoluteUri && o.BaseUrl.Scheme == Uri.UriSchemeHttps
        && o.BaseUrl.AbsolutePath.EndsWith('/') && o.MaxAgeMinutes >= o.RefreshMinutes,
        "Weather requires an HTTPS base directory and a maximum age at least as long as the refresh interval.")
    .ValidateOnStart();
builder.Services.AddHttpClient<OpenMeteoClient>((provider, client) =>
{
    var settings = provider.GetRequiredService<IOptions<WeatherOptions>>().Value;
    client.BaseAddress = settings.BaseUrl;
    client.Timeout = TimeSpan.FromSeconds(settings.TimeoutSeconds);
});
builder.Services.AddMemoryCache();
builder.Services.AddSingleton<IWeatherForecastService, WeatherForecastService>();

// JWT access tokens (#84). The signing key comes from configuration (Jwt__SigningKey on the server) and is
// validated at startup, so a deploy without it fails loudly instead of running with no or a weak key.
// Build-time OpenAPI generation runs without configuration, so it gets a throwaway key.
if (isOpenApiGeneration)
    builder.Configuration["Jwt:SigningKey"] ??= new string('x', JwtOptions.SigningKeyMinLength);
builder.Services.AddOptions<JwtOptions>()
    .Bind(builder.Configuration.GetSection(JwtOptions.SectionName))
    .ValidateDataAnnotations()
    .ValidateOnStart();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<ITokenService, TokenService>();
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
builder.Services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
    .Configure<IOptions<JwtOptions>>((bearer, jwtOptions) =>
    {
        var jwt = jwtOptions.Value;
        bearer.MapInboundClaims = false; // keep "sub" and "name" as written in the token
        bearer.TokenValidationParameters = new TokenValidationParameters
        {
            ValidIssuer = jwt.Issuer,
            ValidAudience = jwt.Audience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.SigningKey)),
            ValidateIssuerSigningKey = true,
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(30),
            NameClaimType = "name",
        };
    });
builder.Services.AddAuthorization();
// Don't announce the web server ("Server: Kestrel") to scanners.
builder.WebHost.ConfigureKestrel(options => options.AddServerHeader = false);
builder.Services.AddApiRateLimiting(builder.Configuration);
builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
{
    // Native React Native requests send no Origin header, so this only matters for web/Expo web.
    if (corsOptions.AllowedOrigins.Length > 0)
        policy.WithOrigins(corsOptions.AllowedOrigins).AllowAnyHeader().AllowAnyMethod();
}));

var app = builder.Build();

// First, so everything after it (logs, rate limits) sees the real client IP behind the proxy.
app.UseForwardedHeaders();
app.UseMiddleware<SecurityHeadersMiddleware>();
app.UseMiddleware<ExceptionHandlingMiddleware>();
app.UseHttpLogging();
app.UseCors();
app.UseAuthentication();
// After authentication, so logged-in users are limited per account instead of per IP.
app.UseRateLimiter();
app.UseAuthorization();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwaggerUI(options => options.SwaggerEndpoint("/openapi/v1.json", "LinkUp.Api v1"));
}

app.MapControllers();
app.MapStripeWebhook();

// Not during build-time OpenAPI generation, which runs this file without a database.
if (!isOpenApiGeneration)
{
    if (!aiConfigured)
        app.Logger.LogWarning("Ai:ApiKey is not set, so /api/plans/generate returns stub plans instead of AI plans.");
    await app.MigrateDatabaseAsync();
}

await app.RunAsync();
