using Action_Delay_API.Extensions;
using Action_Delay_API.Middleware;
using Action_Delay_API.Models.API.Local;
using Action_Delay_API.Models.API.Requests.DTOs;
using Action_Delay_API.Models.API.Responses;
using Action_Delay_API.Models.API.Responses.DTOs;
using Action_Delay_API.Models.Services.v2;
using FluentResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Swashbuckle.AspNetCore.Annotations;
using Swashbuckle.AspNetCore.Filters;

namespace Action_Delay_API.Controllers.v2;

[Route("v2/externaljob")]
[ApiExplorerSettings(IgnoreApi = true)]
[ExternalJobApiKey]
// Ingest batches are small; the default is 30MB
[RequestSizeLimit(10 * 1024 * 1024)]
public class ExternalJobController : CustomBaseController
{
    private readonly IExternalJobService _externalJobService;
    private readonly ILogger _logger;


    public ExternalJobController(IExternalJobService externalJobService,
        ILogger<ExternalJobController> logger)
    {
        _externalJobService = externalJobService;
        _logger = logger;
    }


[HttpPost("SendJobResult")]
    [SwaggerResponse(200, Type = typeof(DataResponse<bool>),
        Description = "On success, return a boolean indicating success")]

    public async Task<IActionResult> SendJobResult([FromBody] JobResultRequestDTO jobResult, CancellationToken token)
    {
        int coloId = 0; 
        if (this.HttpContext.Request.Headers.TryGetValue("colo", out var coloCode) && String.IsNullOrWhiteSpace(coloCode) == false &&
                int.TryParse(coloCode, out var foundColoId))
        {
            coloId = foundColoId;
        }

        return (await _externalJobService.SendJobResult(jobResult, coloId, token)).MapToResult();
    }


    [HttpPost("IngestMetrics")]
    [SwaggerResponse(200, Type = typeof(DataResponse<bool>),
        Description = "On success, return a boolean indicating success")]

    public async Task<IActionResult> IngestMetrics([FromBody] GenericDataIngestDTO jobResult, CancellationToken token)
    {
        return (await _externalJobService.IngestGenericMetric(jobResult, token)).MapToResult();
    }

    

}