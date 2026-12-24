import { inProgressAfterMs } from '../data/jobHealth';
import { formatDuration as formatTime, durationParts as formatTimeReturnUnit, rawDuration } from '../lib/duration';
import { API_ERROR } from '../lib/provider';
// Strip any stale value-good|elevated|bad class — the value text is no longer color-coded.
function applyHealthClass(el) {
  if (!el) return;
  el.className = el.className.replace(/\bvalue-(good|elevated|bad)\b/g, "").replace(/\s+/g, " ").trim();
}

const connection = new signalR.HubConnectionBuilder()
  .withUrl("https://delay.cloudflare.chaika.me/v2/jobs/signalr", {
    transport: signalR.HttpTransportType.WebSockets,
    skipNegotiation: true,
  })
  .configureLogging(signalR.LogLevel.Information)
  .withHubProtocol(new signalR.protocols.msgpack.MessagePackHubProtocol())
  .build();

const connStatus = document.getElementById("websocket-conn-status");

async function start() {
  try {
    await connection.start();
    console.log("SignalR Connected " + connection.state);
    console.log(connection);
    connStatus.innerText = "Live updates: connected";
    connStatus.classList = ["websocket-connected"];
    await connection.invoke("SubscribeToJob", globalThis.jobName);
  } catch (err) {
    console.log(err);
    connStatus.innerText = "Reconnecting: Not Live";
    setTimeout(start, 5000);
  }
}

connection.onreconnecting((error) => {
  connStatus.innerText = "Reconnecting: Not Live";
  connStatus.classList = [];
});

connection.onclose(async () => {
  connStatus.innerText = "Live updates: disconnected";
  connStatus.classList = [];
  await start();
});

connection.on("receivelocationupdate", (subject, data) => {
  connStatus.innerText = `Live updates: connected`;
  try {
    var tryGetJobMapIframe = document.getElementById("jobmapiframe");
    if (tryGetJobMapIframe) {
      tryGetJobMapIframe.contentWindow.postMessage(
        { call: "updateLocationStatus", value: data },
        "https://jobmap.cloudflare.chaika.me"
      );
    }
  } catch (exception) {
    console.error(exception);
    console.log(`error sending job update to iframe`);
  }

  const statusEl = document.getElementById(`loc-status-${data.LocationName}`);
  if (statusEl) {
    statusEl.textContent = data.Status;
    statusEl.className = data.Status === 'Deployed' ? 'text-green-600'
      : data.Status === 'Errored' ? 'text-red-500' : 'text-yellow-500';
  }
  const delayEl = document.getElementById(`loc-delay-${data.LocationName}`);
  if (delayEl && data.RunLength != null)
    delayEl.textContent = formatTime(Number(data.RunLength));
  const updEl = document.getElementById(`loc-updated-${data.LocationName}`);
  if (updEl) updEl.textContent = new Date().toLocaleTimeString();
});

connection.on("ReceiveJobUpdate", (subject, data) => {
  connStatus.innerText = `Live updates: connected`;

  try {
    var tryGetJobMapIframe = document.getElementById("jobmapiframe");
    if (tryGetJobMapIframe) {
      tryGetJobMapIframe.contentWindow.postMessage(
        { call: "updateJobStatus", value: data },
        "https://jobmap.cloudflare.chaika.me"
      );
    }
  } catch (exception) {
    console.error(exception);
    console.log(`error sending job update to iframe`);
  }

  var getCurrentData = globalThis.jobData;
  if (getCurrentData) {
    // new state is now old!
    if (data.Status == "Pending") {
      getCurrentData.lastRunLengthMs = getCurrentData.currentRunLengthMs;
      getCurrentData.lastRunStatus = getCurrentData.currentRunStatus;
      getCurrentData.lastRunTime = getCurrentData.currentRunTime;
    }
    getCurrentData.currentRunLengthMs = data.RunLength;
    getCurrentData.currentRunStatus = data.Status;
    getCurrentData.currentRunTime = new Date(
      new Date().getTime() - data.RunLength
    );
    handleJobUpdateData(getCurrentData.internalJobName);
  }
});

// update dates and data from other set intervals
setInterval(async () => {
  try {
    handleJobUpdateData(globalThis.jobData.internalJobName);
  } catch (exception) {
    console.error(exception);
    console.log(`Error in refresh data`);
  }
}, 5_000);

// job data force!
setInterval(async () => {
  try {
    const getJobs = await (
      await fetch(
        `https://delay.cloudflare.chaika.me/v2/jobs/${globalThis.jobData.internalJobName}`
      )
    ).json();
    globalThis.jobData = getJobs.data;
  } catch (exception) {
    console.error(exception);
    console.log(`Error in job refresh, are you interwebular connected?`);
  }
}, 30_000);

// analytics!!
setInterval(async () => {
  try {
    const getAnalytics = await (
      await fetch(
        `https://delay.cloudflare.chaika.me/v1/quick/QuickAnalytics/${globalThis.jobData.internalJobName}`
      )
    ).json();
    globalThis.jobStats = getAnalytics;
  } catch (exception) {
    console.error(exception);
    console.log(
      `Error in job analytics refresh, are you interwebular connected?`
    );
  }
}, 120_000);

async function handleJobUpdateData(internalJobNameUpdate) {
  var getCurrentData = globalThis.jobData;
  // One job's figures: unlike the per-type answer, its rows carry no job_name
  var tryGetAnalytics = globalThis.jobStats;
  let lastUpdatedTxt = "";
  let delayTxt = "";
  let displayedMs;
  let delayTxtUnit = "";
  if (!getCurrentData) {
    console.log(
      `Couldn't get current data for ${internalJobNameUpdate}, aborting?`
    );
    return;
  }
  let pending = document.getElementById(
    "pending" + getCurrentData.internalJobName
  );

  const job = getCurrentData;

  const type = getCurrentData.jobType;




  // Parsing quickanalytics and updating the HTML
  let peakPeriod,
    dailyMedian,
    getJobMedian,
    monthlyMedian,
    peakPeriodTxt,
    quarterlyMedian;

  let quickAnalyticsData = tryGetAnalytics;

  quickAnalyticsData?.forEach((item) => {
    switch (item.period) {
      case "Last 1 Day":
        dailyMedian = formatTime(parseInt(item.median_run_length));
        if (item.median_run_length && parseInt(item.median_run_length) > 0)
          getJobMedian = parseInt(item.median_run_length);
        break;
      case "Last 30 Days":
        monthlyMedian = formatTime(parseInt(item.median_run_length));
        break;
      case "Last 90 Days":
        quarterlyMedian = formatTime(parseInt(item.median_run_length));
        break;
      default:
        peakPeriod = formatTime(parseInt(item.median_run_length));
        peakPeriodTxt = `From ${new Date(
          item.period + "Z"
        ).toLocaleTimeString()} - ${new Date(
          new Date(item.period + "Z").getTime() +
            parseInt(item.median_run_length)
        ).toLocaleTimeString()}`;
    }
  });

  var runTimeToUse = job.currentRunTime;
  var runLengthToUse = job.currentRunLengthMs;

  if (job.currentRunStatus === "Deployed") {
    if (job.internalJobName === "cron") {
      delayTxtUnit =
        "Last Event: " +
        formatTime(new Date() - new Date(job.currentRunTime)) +
        " ago";
      /*
        if (job.currentRunLengthMs < 120000) {
            cronId.textContent = "Healthy";
            cronId.className =  cronId.className.replaceAll("highlightYellow", "") + 'highlightGreen';
        }
        else {
            cronId.textContent = "Delayed";
            pending.className =  cronId.className.replaceAll("highlightGreen", "") + 'sub-header highlightYellow';
        }
		*/
    } else {
      [delayTxt, delayTxtUnit] = formatTimeReturnUnit(displayedMs = job.currentRunLengthMs);
    }
    pending.className = "text-center mb-2 h-4";
    pending.textContent = "";
  } else if (
    job.currentRunStatus === "Undeployed" &&
    (!getJobMedian || job.currentRunLengthMs > getJobMedian * 1.2) &&
    job.currentRunLengthMs > inProgressAfterMs(job.internalJobName, 5000)
  ) {
    [delayTxt, delayTxtUnit] = formatTimeReturnUnit(displayedMs = job.currentRunLengthMs);
    if (
      (!getJobMedian || job.currentRunLengthMs * 3 > getJobMedian) &&
      job.currentRunLengthMs > 30000
    ) {
      pending.textContent = "IN PROGRESS";
      pending.className = "highlightRed  text-center mb-2 h-4";
    } else {
      pending.textContent = "IN PROGRESS";
      pending.className = "highlightYellow  text-center mb-2 h-4";
    }
  } else if (
    job.currentRunStatus == "API_Error" &&
    job.lastRunStatus == "API_Error"
  ) {
    delayTxt = API_ERROR;
    delayTxtUnit = "";
    pending.textContent = API_ERROR;
    pending.className = "highlightRed  text-center mb-2 h-4";
  } else {
    [delayTxt, delayTxtUnit] = formatTimeReturnUnit(displayedMs = job.lastRunLengthMs);
    pending.className = "text-center mb-2 h-4";
    pending.textContent = "";
    runTimeToUse = job.lastRunTime;
    runLengthToUse = job.lastRunLengthMs;
  }

  let noLastUpdate = false;

  lastUpdatedTxt =
    formatTime(
      new Date() - new Date(new Date(runTimeToUse).getTime() + runLengthToUse)
    ) + " ago";
  if (job.internalJobName === "cron") {
    noLastUpdate = true;
  }
  if (
    pending.textContent == "" &&
    (job.currentRunStatus == "Pending" || job.currentRunStatus == "Undeployed")
  ) {
    if (job.currentRunStatus == "Pending") pending.textContent = "Pending...";
    else pending.textContent = "Running...";
    pending.classList = "text-center mb-2 h-4";
  }

  if (noLastUpdate == false) {
    document.getElementById(
      `lastUpdate${job.internalJobName}`
    ).innerText = `${lastUpdatedTxt}`;
  }

  const delayNumberEl = document.getElementById(`delayNumber${job.internalJobName}`);
  delayNumberEl.innerText = `${delayTxt}`;
  const raw = displayedMs == null ? undefined : rawDuration(displayedMs);
  if (raw) delayNumberEl.dataset.raw = raw;
  else delete delayNumberEl.dataset.raw;
  const hasIncident = (globalThis.incidents || []).some(
    (i) => i.target === job.internalJobName && i.active
  );
  applyHealthClass(delayNumberEl, job, hasIncident);
  document.getElementById(
    `delayUnit${job.internalJobName}`
  ).innerText = `${delayTxtUnit}`;

  const el1d = document.getElementById(`median1d${job.internalJobName}`);
  if (el1d && dailyMedian) el1d.innerText = dailyMedian;
}

start();
