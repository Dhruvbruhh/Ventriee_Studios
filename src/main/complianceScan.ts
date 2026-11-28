import { buildComplianceReport, type ComplianceReport } from '../shared/compliance'
import { collectFiles } from './securityScan'

/** File-based half of the compliance screen: reads the project, never writes to it. */
export function scanComplianceProject(root: string): ComplianceReport {
  const { files, truncated } = collectFiles(root)
  return buildComplianceReport(root, files, truncated)
}
