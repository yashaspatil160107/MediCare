import { supabase } from './supabase.js'
import { generateDoseOccurrencesWithClient } from './doseGenerationService.js'

// Both endpoints are required: callers must choose a finite window explicitly.
export function generateDoseOccurrences({ startDate, endDate } = {}) {
  return generateDoseOccurrencesWithClient(supabase, { startDate, endDate })
}
