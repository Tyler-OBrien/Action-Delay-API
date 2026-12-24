export interface GetJobs {
    data: Job[];
}

export interface Job {
    jobName:                string;
    internalJobName:        string;
    lastRunTime:            Date;
    lastRunLengthMs:        number;
    lastRunStatus:          string;
    currentRunTime:         Date;
    currentRunLengthMs?:    number;
    currentRunStatus:       string;
    predictedDelayLengthMs: number;
    predictedRunTime:       Date;
    predictedRunStatus:     string;
    jobDescription: string; 
    type: string;
    /** The API's job type, such as CloudflareDelay or Perf. */
    jobType?: string;
}
