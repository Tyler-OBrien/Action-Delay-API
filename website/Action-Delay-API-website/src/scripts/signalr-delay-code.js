import { inProgressAfterMs } from '../data/jobHealth';
import { formatDuration as formatTime, durationParts as formatTimeReturnUnit, rawDuration } from '../lib/duration';
import { API_ERROR, DELAY_TYPE } from '../lib/provider';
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
    await connection.invoke("SubscribeToType", DELAY_TYPE);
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

connection.on("ReceiveJobUpdate", (subject, data) => {
  connStatus.innerText = `Live updates: connected - Last Update: ${new Date().toLocaleTimeString()}`;

  var getCurrentData = globalThis.jobData.find(
    (job) => job.internalJobName == data.JobName
  );
  if (getCurrentData) {
    // new state is now old!
    if (data.Status == "Pending") {
      getCurrentData.lastRunLengthMs = getCurrentData.currentRunLengthMs;
      getCurrentData.lastRunStatus = getCurrentData.currentRunStatus;
      getCurrentData.lastRunTime = getCurrentData.currentRunTime;
    }
    getCurrentData.currentRunLengthMs = data.RunLength;
    getCurrentData.currentRunStatus = data.Status;
    getCurrentData.currentRunTime = new Date(new Date().getTime());
    handleJobUpdateData(getCurrentData.internalJobName);
    notifyJobUpdate(getCurrentData);
  }
});

// The leaderboard island (components/overview/ListingOverview.jsx) listens for
// this rather than being handed DOM ids to patch.
function notifyJobUpdate(job) {
  window.dispatchEvent(new CustomEvent("adp:job-update", { detail: job }));
}

// update dates and data from other set intervals
setInterval(async () => {
  try {
    for (let job of globalThis.jobData) {
      handleJobUpdateData(job.internalJobName);
    }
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
        `https://delay.cloudflare.chaika.me/v2/jobs/type/${DELAY_TYPE}`
      )
    ).json();
    for (const newJobData of getJobs.data) {
      var tryGetOldJob = globalThis.jobData.find(
        (job) => job.internalJobName == newJobData.internalJobName
      );
      if (tryGetOldJob) {
        if (
          new Date(tryGetOldJob.currentRunTime) >
          new Date(newJobData.currentRunTime)
        )
          newJobData.currentRunTime = tryGetOldJob.currentRunTime; // we abuse this for Last Update a bit, when technically it's just "Last Job Start Date", and runTime + runLength still misses API/Pending time, so we need to scuff this a bit to prevent weirdness with time going backwards, all in the name of UI
      }
    }
    globalThis.jobData = getJobs.data.filter(
      (job) => job.internalJobName != "workertesting"
    );
    globalThis.jobData.forEach(notifyJobUpdate);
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
        `https://delay.cloudflare.chaika.me/v1/quick/QuickAnalytics/type/${DELAY_TYPE}`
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
  var getCurrentData = globalThis.jobData.find(
    (job) => job.internalJobName == internalJobNameUpdate
  );
  var tryGetAnalytics = globalThis.jobStats.filter((job) => job.job_name === internalJobNameUpdate);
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
    formatTime(new Date() - new Date(new Date(runTimeToUse).getTime())) +
    " ago";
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
    ).innerText = `Last Update: ${lastUpdatedTxt}`;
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
  const el30d = document.getElementById(`median30d${job.internalJobName}`);
  if (el30d && monthlyMedian) el30d.innerText = monthlyMedian;
  const el90d = document.getElementById(`median${job.internalJobName}`);
  if (el90d && quarterlyMedian) el90d.innerText = quarterlyMedian;
}

start();
