// WGS84 metres per degree in the flight's east/north plane. The planner,
// terrain and cockpit use the same scale for the lifetime of the flight.
export function flightScale(latitudeDegrees) {
  const radians = Math.PI / 180;
  const latitude = latitudeDegrees * radians;
  const eccentricitySquared = 0.00669437999014;
  const denom = Math.sqrt(1 - eccentricitySquared * Math.sin(latitude) ** 2);
  return {
    mx: 6378137 / denom * Math.cos(latitude) * radians,
    mz: 6378137 * (1 - eccentricitySquared) / denom ** 3 * radians,
  };
}
