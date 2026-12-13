"use strict";

const countries = Object.freeze({
    ARE: Object.freeze({ alpha2: "AE", name: "United Arab Emirates", enabled: true }),
    EGY: Object.freeze({ alpha2: "EG", name: "Egypt", enabled: true }),
    JOR: Object.freeze({ alpha2: "JO", name: "Jordan", enabled: true }),
    MAR: Object.freeze({ alpha2: "MA", name: "Morocco", enabled: true }),
    TUN: Object.freeze({ alpha2: "TN", name: "Tunisia", enabled: true }),
    DZA: Object.freeze({ alpha2: "DZ", name: "Algeria", enabled: true }),
    TUR: Object.freeze({ alpha2: "TR", name: "Turkey", enabled: true }),
    IND: Object.freeze({ alpha2: "IN", name: "India", enabled: true }),
    CHN: Object.freeze({ alpha2: "CN", name: "China", enabled: true }),
    JPN: Object.freeze({ alpha2: "JP", name: "Japan", enabled: true }),
    SGP: Object.freeze({ alpha2: "SG", name: "Singapore", enabled: true }),
    MYS: Object.freeze({ alpha2: "MY", name: "Malaysia", enabled: true }),
    IDN: Object.freeze({ alpha2: "ID", name: "Indonesia", enabled: true }),
    GBR: Object.freeze({ alpha2: "GB", name: "United Kingdom", enabled: true }),
    DEU: Object.freeze({ alpha2: "DE", name: "Germany", enabled: true }),
    FRA: Object.freeze({ alpha2: "FR", name: "France", enabled: true }),
    USA: Object.freeze({ alpha2: "US", name: "United States", enabled: true }),
    CAN: Object.freeze({ alpha2: "CA", name: "Canada", enabled: true }),
    BRA: Object.freeze({ alpha2: "BR", name: "Brazil", enabled: true }),
    ZAF: Object.freeze({ alpha2: "ZA", name: "South Africa", enabled: true })
});

const worldBank = Object.freeze({
    baseUrl: "https://api.worldbank.org/v2",
    format: "json",
    perPage: 100,
    enabled: true,
    countries,
    excludedCountries: Object.freeze(["SAU", "SA"])
});

module.exports = { worldBank };
