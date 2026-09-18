import { prisma } from './src/config/prisma';
import { connectMongo, disconnectMongo } from './src/config/mongo';
import { DeviceEventModel } from './src/mongo/models/deviceEvent.model';
import { redis, redisKey } from './src/config/redis';
import { SiteService } from './src/modules/site/site.service';
import dayjs from 'dayjs';

const siteService = new SiteService();

async function runBenchmark() {
    console.log('--- Starting Benchmark & Profiling ---');
    await connectMongo();

    // 1. Inspect MongoDB Indexes
    console.log('\n--- 1. MongoDB Collection Indexes ---');
    try {
        const indexes = await DeviceEventModel.collection.indexes();
        console.log('Indexes on', DeviceEventModel.collection.name, ':', JSON.stringify(indexes, null, 2));
    } catch (err: any) {
        console.error('Error fetching indexes:', err.message);
    }

    // 2. Explain Execution Plan on MongoDB
    console.log('\n--- 2. MongoDB Execution Plan (explain executionStats) ---');
    try {
        const explain = await (DeviceEventModel.findOne({ module_id: 4237 })
            .sort({ createdAt: -1 }) as any)
            .explain('executionStats');
        console.log('Query Execution Stats:');
        console.log('nReturned:', explain.executionStats?.nReturned);
        console.log('executionTimeMillis:', explain.executionStats?.executionTimeMillis, 'ms');
        console.log('totalDocsExamined:', explain.executionStats?.totalDocsExamined);
        console.log('totalKeysExamined:', explain.executionStats?.totalKeysExamined);
        console.log('winningPlan stage:', explain.queryPlanner?.winningPlan?.stage);
        console.log('inputStage:', JSON.stringify(explain.queryPlanner?.winningPlan?.inputStage, null, 2));
    } catch (err: any) {
        console.error('Error in explain:', err.message);
    }

    // 3. Measure Step-by-Step Latency for Device 22
    console.log('\n--- 3. Step-by-Step Latency Breakdown for Device 22 ---');
    const deviceIdOrSochiotId = '22';
    const mockNonAdminUser: any = {
        id: '209',
        email: 'ocoolchaudhary@gmail.com',
        roles: ['VIEWER'],
        permissions: ['PERM_VIEW_DEVICE'],
        isRootUser: false,
    };

    const iterations = 10;
    const timings = {
        redisGet: [] as number[],
        prismaDeviceLookup: [] as number[],
        nonAdminSiteAccessCheck: [] as number[],
        mongoParallelFetch: [] as number[],
        mongoSequentialFetch: [] as number[],
        dataParsing: [] as number[],
        redisSet: [] as number[],
        totalWithoutCache: [] as number[],
    };

    for (let i = 0; i < iterations; i++) {
        // Step A: Redis GET
        const tRedisGet0 = performance.now();
        const cacheKey = redisKey('dev_latest_events', `all_${deviceIdOrSochiotId}`);
        await redis.get(cacheKey);
        const tRedisGet = performance.now() - tRedisGet0;
        timings.redisGet.push(tRedisGet);

        // Step B: Prisma Device Lookup
        const tPrisma0 = performance.now();
        const numericId = Number(deviceIdOrSochiotId);
        const isNumeric = !isNaN(numericId);
        const device = await prisma.device.findFirst({
            where: {
                OR: [
                    { bmsDeviceId: String(deviceIdOrSochiotId) },
                    ...(isNumeric ? [{ id: numericId }, { sochiotDeviceIds: { has: numericId } }] : []),
                ],
                isActive: true,
            },
            select: {
                id: true,
                bmsDeviceId: true,
                name: true,
                category: true,
                templateName: true,
                buildingId: true,
                assetId: true,
                siteId: true,
                sochiotMeta: true,
                site: { select: { sochiotLocationId: true } },
                building: { select: { name: true } },
                asset: { select: { id: true, name: true, assetType: true } },
                settings: {
                    where: { isDisplayed: true },
                    orderBy: { displayOrder: 'asc' },
                },
            },
        });
        const tPrisma = performance.now() - tPrisma0;
        timings.prismaDeviceLookup.push(tPrisma);

        if (!device) {
            console.error('Device 22 not found!');
            break;
        }

        // Step C: Permission Check for non-admin user
        const tPerm0 = performance.now();
        const accessibleSites = await siteService.getAccessibleSites(null, mockNonAdminUser);
        const permittedSiteIds = new Set(accessibleSites.map((s: any) => s.id));
        if (device.siteId) permittedSiteIds.has(device.siteId);
        const tPerm = performance.now() - tPerm0;
        timings.nonAdminSiteAccessCheck.push(tPerm);

        // Settings
        let settings = device.settings || [];
        const moduleIdSet = new Set<number>();
        for (const setting of settings) {
            if (setting.moduleId != null) {
                moduleIdSet.add(setting.moduleId);
            }
        }
        const moduleIds = Array.from(moduleIdSet);

        // Step D: MongoDB Parallel Fetch with Projection
        const projection: Record<string, 1> = { module_id: 1, createdAt: 1, generated_at: 1, module_type: 1 };
        for (const s of settings) if (s.sochiotFieldName) projection[s.sochiotFieldName] = 1;

        const tMongo0 = performance.now();
        const eventDocs = await Promise.all(
            moduleIds.map((mId) =>
                DeviceEventModel.findOne({ module_id: mId }, projection)
                    .sort({ createdAt: -1 })
                    .lean()
                    .exec()
            )
        );
        const tMongo = performance.now() - tMongo0;
        timings.mongoParallelFetch.push(tMongo);

        // Step D2: MongoDB Sequential Fetch (for comparison)
        const tMongoSeq0 = performance.now();
        for (const mId of moduleIds) {
            await DeviceEventModel.findOne({ module_id: mId })
                .sort({ createdAt: -1 })
                .lean()
                .exec();
        }
        const tMongoSeq = performance.now() - tMongoSeq0;
        timings.mongoSequentialFetch.push(tMongoSeq);

        const eventMap = new Map<number, any>();
        eventDocs.forEach((doc, idx) => {
            if (doc) eventMap.set(moduleIds[idx], doc);
        });

        // Step E: Data Parsing
        const tParse0 = performance.now();
        let latestOverallTimestamp = 0;
        const parsedFields = settings.map((setting) => {
            const event = setting.moduleId ? eventMap.get(setting.moduleId) : null;
            const eventTime = event
                ? (event.generated_at || (event.createdAt ? new Date(event.createdAt).getTime() : 0))
                : 0;
            if (eventTime > latestOverallTimestamp) latestOverallTimestamp = eventTime;
            const hasValue = event && event[setting.sochiotFieldName] !== undefined && event[setting.sochiotFieldName] !== null;
            return {
                id: setting.id,
                moduleId: setting.moduleId,
                moduleName: setting.moduleName || null,
                fieldName: setting.sochiotFieldName,
                displayName: setting.displayName,
                dataType: setting.dataType,
                unit: setting.unit ?? null,
                currentValue: hasValue ? event[setting.sochiotFieldName] : null,
                time: hasValue ? eventTime : null,
                timeFormatted: hasValue && eventTime ? dayjs(eventTime).format('DD MMM YYYY hh:mm a') : null,
            };
        });
        const tParse = performance.now() - tParse0;
        timings.dataParsing.push(tParse);

        // Step F: Redis SET
        const tRedisSet0 = performance.now();
        await redis.set(cacheKey, JSON.stringify({ parsedFields }), 'EX', 5);
        const tRedisSet = performance.now() - tRedisSet0;
        timings.redisSet.push(tRedisSet);

        const totalWithoutCache = tPrisma + tMongo + tParse;
        timings.totalWithoutCache.push(totalWithoutCache);
    }

    const calcStats = (arr: number[]) => {
        const sorted = [...arr].sort((a, b) => a - b);
        const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
        const median = sorted[Math.floor(sorted.length / 2)];
        const min = sorted[0];
        const max = sorted[sorted.length - 1];
        const p95 = sorted[Math.floor(sorted.length * 0.95)];
        return { avg: avg.toFixed(1), median: median.toFixed(1), min: min.toFixed(1), max: max.toFixed(1), p95: p95.toFixed(1) };
    };

    console.log('\n--- 4. Benchmarking Results (10 iterations) [in ms] ---');
    console.table({
        'Redis GET (local)': calcStats(timings.redisGet),
        'Prisma Device Lookup (Postgres)': calcStats(timings.prismaDeviceLookup),
        'Non-Admin Site Access Check': calcStats(timings.nonAdminSiteAccessCheck),
        'MongoDB Parallel Fetch (2 modules)': calcStats(timings.mongoParallelFetch),
        'MongoDB Sequential Fetch (2 modules)': calcStats(timings.mongoSequentialFetch),
        'Data Parsing & Mapping (CPU)': calcStats(timings.dataParsing),
        'Redis SET (local)': calcStats(timings.redisSet),
        'Total Core Work (Prisma + Mongo + Parse)': calcStats(timings.totalWithoutCache),
    });

    await disconnectMongo();
    await prisma.$disconnect();
    redis.disconnect();
    console.log('\n--- Benchmark Completed ---');
}

runBenchmark().catch(console.error);
