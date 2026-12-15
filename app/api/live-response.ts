// A short shared cache absorbs simultaneous checks after a scan. Do not use
// stale-while-revalidate or cache the check in the browser between visits.
export function liveResponse(data: unknown) {
  return Response.json(data, {
    headers: {
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Vercel-CDN-Cache-Control": "public, s-maxage=30",
    },
  });
}
