-- Check which field keys have snapshots vs which are in settings
-- All settings that are graphable
SELECT ds."sochiotFieldName", ds."displayName", ds."moduleId", ds."deviceId",
       CASE WHEN ts.cnt IS NOT NULL THEN ts.cnt ELSE 0 END as snapshot_count
FROM device_settings ds
LEFT JOIN (
    SELECT "fieldKey", COUNT(*) as cnt 
    FROM telemetry_snapshots 
    WHERE "windowStart" >= '2026-06-28 00:00:00'
    GROUP BY "fieldKey"
) ts ON ds."sochiotFieldName" = ts."fieldKey"
WHERE ds.graphable = true
ORDER BY ds."deviceId", ds."sochiotFieldName";
