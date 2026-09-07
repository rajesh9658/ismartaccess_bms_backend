/**
 * Site Templates and Features Enums
 * Synchronized with frontend SCADA / BMS templates and feature modules
 */

export enum SiteTemplate {
  SMART_DG = 'Smart-DG',
  ENERGY_METER = 'EnergyMeter',
  AIR_COMPRESSOR = 'AirCompressor',
  SOLAR_SYSTEM = 'SolarSystem',
  PUMPS = 'Pumps',
  CHILLERS = 'Chillers',
  AHUS = 'AHUs',
  COOLING_TOWERS = 'Cooling-Towers',
  BOILERS = 'Boilers',
  HVAC_SYSTEM = 'HVAC-System',
}

export enum SiteFeature {
  DASHBOARD = 'Dashboard',
  WATER_MANAGEMENT = 'Water-Management',
  MOTORS = 'Motors',
  DG_SET = 'DG-Set',
  ALARM_SYSTEM = 'Alarm-System',
  LT_PANEL = 'LT-Panel',
  TRANSFORMER = 'Transformer',
  FIRE = 'Fire',
  TICKETING = 'Ticketing',
  SERVICE_HISTORY = 'Service-History',
  MAINTENANCE = 'Maintenance',
  ENERGY_METERING = 'Energy-Metering',
  DAILY_DPR = 'Daily-DPR',
  VRV = 'VRV',
  AQI_SENSOR = 'AQI-Sensor',
  HVAC = 'HVAC',
  AC = 'AC',
}

export interface EnumMetadataItem<T extends string = string> {
  id: T;
  label: string;
}

export const SITE_TEMPLATES_METADATA: EnumMetadataItem<SiteTemplate>[] = [
  { id: SiteTemplate.ENERGY_METER, label: 'Energy Meter' },
  { id: SiteTemplate.SMART_DG, label: 'Smart DG' },
  { id: SiteTemplate.AIR_COMPRESSOR, label: 'Air Compressor' },
  { id: SiteTemplate.SOLAR_SYSTEM, label: 'Solar System' },
  { id: SiteTemplate.PUMPS, label: 'Pumps' },
  { id: SiteTemplate.CHILLERS, label: 'Chillers' },
  { id: SiteTemplate.AHUS, label: 'AHUs' },
  { id: SiteTemplate.COOLING_TOWERS, label: 'Cooling Towers' },
  { id: SiteTemplate.BOILERS, label: 'Boilers' },
  { id: SiteTemplate.HVAC_SYSTEM, label: 'HVAC System' },
];

export const SITE_FEATURES_METADATA: EnumMetadataItem<SiteFeature>[] = [
  { id: SiteFeature.DASHBOARD, label: 'Dashboard' },
  { id: SiteFeature.WATER_MANAGEMENT, label: 'Water Management' },
  { id: SiteFeature.MOTORS, label: 'Motors' },
  { id: SiteFeature.DG_SET, label: 'DG Set' },
  { id: SiteFeature.ALARM_SYSTEM, label: 'Alarm System' },
  { id: SiteFeature.LT_PANEL, label: 'LT Panel' },
  { id: SiteFeature.TRANSFORMER, label: 'Transformer' },
  { id: SiteFeature.FIRE, label: 'Fire' },
  { id: SiteFeature.TICKETING, label: 'Ticketing' },
  { id: SiteFeature.MAINTENANCE, label: 'Maintenance' },
  { id: SiteFeature.SERVICE_HISTORY, label: 'Service History' },
  { id: SiteFeature.DAILY_DPR, label: 'Daily DPR' },
  { id: SiteFeature.ENERGY_METERING, label: 'Energy Metering' },
  { id: SiteFeature.VRV, label: 'VRV' },
  { id: SiteFeature.AQI_SENSOR, label: 'AQI Sensor' },
  { id: SiteFeature.HVAC, label: 'HVAC' },
  { id: SiteFeature.AC, label: 'AC' },
];
