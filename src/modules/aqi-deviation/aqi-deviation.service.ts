import { prisma } from '../../config/prisma';
import { SiteService } from '../site/site.service';
import { SetAqiDeviationRangeInput } from './aqi-deviation.dto';

const siteService = new SiteService();

export class AqiDeviationService {
  async getLatestRange(siteId: number) {
    // Ensure site exists
    await siteService.findById(siteId);

    const latest = await prisma.aqiDeviationRange.findFirst({
      where: { siteId },
      orderBy: { createdAt: 'desc' }
    });

    return latest || {
      siteId,
      minTemp: 4.0,
      maxTemp: 6.0,
      createdAt: new Date(),
    };
  }

  async setRange(siteId: number, data: SetAqiDeviationRangeInput, userId?: string) {
    // Ensure site exists
    await siteService.findById(siteId);

    const range = await prisma.aqiDeviationRange.create({
      data: {
        siteId,
        minTemp: data.minTemp,
        maxTemp: data.maxTemp,
        createdBy: userId,
      }
    });

    return range;
  }
}
