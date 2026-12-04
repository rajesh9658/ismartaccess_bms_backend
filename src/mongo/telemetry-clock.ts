import type { PipelineStage } from 'mongoose';

const epochSecondsLimit = 32_503_680_000;

function asDouble(input: unknown) {
  return { $convert: { input, to: 'double', onNull: null, onError: null } };
}

function epochMilliseconds(input: string) {
  return {
    $let: {
      vars: {
        epoch: {
          $switch: {
            branches: [
              { case: { $isNumber: input }, then: asDouble(input) },
              {
                case: { $eq: [{ $type: input }, 'string'] },
                then: { $cond: [{ $regexMatch: { input, regex: /^\d+(?:\.\d+)?$/ } }, asDouble(input), null] },
              },
            ],
            default: null,
          },
        },
      },
      in: {
        $cond: [
          { $and: [{ $gt: ['$$epoch', 0] }, { $lte: ['$$epoch', 8.64e15] }] },
          { $trunc: { $cond: [{ $lt: ['$$epoch', epochSecondsLimit] }, { $multiply: ['$$epoch', 1000] }, '$$epoch'] } },
          {
            $switch: {
              branches: [
                { case: { $eq: [{ $type: input }, 'date'] }, then: asDouble({ $toLong: input }) },
                {
                  case: { $eq: [{ $type: input }, 'string'] },
                  then: asDouble({ $toLong: {
                    $cond: [
                      { $regexMatch: { input, regex: /(?:[zZ]|[+-]\d{2}:?\d{2})$/ } },
                      { $dateFromString: { dateString: input, onError: null } },
                      { $dateFromString: { dateString: input, timezone: 'Asia/Kolkata', onError: null } },
                    ],
                  } }),
                },
              ],
              default: null,
            },
          },
        ],
      },
    },
  };
}

export const telemetryClockStages: PipelineStage[] = [
  { $set: { arrivalTimeMs: { $ifNull: [epochMilliseconds('$created_at_timestamp'), epochMilliseconds('$createdAt')] } } },
  { $set: { eventTimeMs: { $ifNull: [epochMilliseconds('$generated_at'), '$arrivalTimeMs'] } } },
];

// Numeric ranges can use source indexes. Legacy encodings are checked against
// the normalized time after these candidates have been selected.
export function telemetryTimeCandidates(field: string, start: number, end: number) {
  return {
    $or: [
      { [field]: { $gte: start, $lt: end } },
      { [field]: { $gte: start / 1000, $lt: end / 1000 } },
      { [field]: { $type: ['string', 'date'] } },
      { [field]: { $not: { $type: ['number', 'string', 'date'] } } },
      { [field]: { $lte: 0 } },
    ],
  };
}

export interface ClockedDeviceEvent {
  _id: unknown;
  module_id: number;
  eventTimeMs: number;
  arrivalTimeMs?: number | null;
  eventSync?: number;
  [field: string]: any;
}

export const telemetryEventOrder = { eventTimeMs: 1, arrivalTimeMs: 1, _id: 1 } as const;
