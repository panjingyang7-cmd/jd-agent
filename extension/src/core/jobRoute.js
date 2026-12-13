/** Use only the explicit position identifier, never the rest of the page URL. */
export function jobRouteId(href) {
  const url = new URL(href)
  return url.pathname.match(/\/job_detail\/([^/?#.]+)/)?.[1] || url.searchParams.get('jobId') || url.searchParams.get('jobid') || ''
}
