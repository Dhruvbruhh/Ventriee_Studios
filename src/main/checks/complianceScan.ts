import { buildComplianceReport, isJurisdiction, type ComplianceReport, type Jurisdiction } from '../../shared/compliance'
import { collectFiles } from './securityScan'
import { scanLicences } from './licenceScan'

/** File-based half of the compliance screen: reads the project, never writes to it. */
export function scanComplianceProject(root: string, jurisdiction: Jurisdiction | null = null): ComplianceReport {
  const { files, truncated } = collectFiles(root)
  return buildComplianceReport(root, files, truncated, isJurisdiction(jurisdiction) ? jurisdiction : null, scanLicences(root))
}
