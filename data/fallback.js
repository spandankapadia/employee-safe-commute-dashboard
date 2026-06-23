export const fallbackSourceState = Object.freeze({
  mode: "unavailable",
  message: "Live advisory unavailable. Verify official sources before travel.",
  useDemoData: false
});

export const fallbackCities = Object.freeze([
  {
    city: "Mumbai",
    dashboardUrl: "cities/mumbai.html",
    riskLevel: "unavailable"
  },
  {
    city: "Delhi NCR",
    dashboardUrl: "cities/delhi.html",
    riskLevel: "unavailable"
  },
  {
    city: "Bengaluru",
    dashboardUrl: "cities/bengaluru.html",
    riskLevel: "unavailable"
  }
]);
