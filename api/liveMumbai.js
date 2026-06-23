export async function fetchLiveMumbai() {
  return {
    city: "Mumbai",
    status: "unavailable",
    sourceStatus: "unavailable",
    errorMessage: "No protected live Mumbai source adapter is configured for the static homepage."
  };
}
