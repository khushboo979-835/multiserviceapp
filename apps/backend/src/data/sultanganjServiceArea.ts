export interface SultanganjWardSeed {
  number: number;
  name: string;
  mohallas: string[];
}

const WARD_MOHALLAS: Record<number, string[]> = {
  1: [
    "सिनेमा रोड (Cinema Road)",
    "कृष्णगढ़ (Krishnagarh)",
    "पोस्ट ऑफिस क्षेत्र (Post Office Area)",
  ],
  2: [
    "बाजार (Bazar)",
    "ध्वजा गली (Dhwaja Gali)",
    "मिल्की मोहल्ला (Milki Mohalla)",
    "गयाघाट (Gayaghat)",
    "पीपल चौक क्षेत्र (Peepal Chowk Area)",
  ],
  3: ["चौक बाजार (Chowk Bazar)"],
  4: ["घाट रोड (Ghat Road)"],
  5: ["घाट रोड (Ghat Road)"],
  6: [
    "ताती टोला (Tati Tola)",
    "कोइरी टोला (Koiri Tola)",
    "मिर्जापुर (Mirzapur)",
  ],
  7: [
    "ताती टोला (Tati Tola)",
    "कोइरी टोला (Koiri Tola)",
    "मिर्जापुर (Mirzapur)",
  ],
  8: [
    "ताती टोला (Tati Tola)",
    "मोदी टोला (Modi Tola)",
    "चौधरी टोला (Choudhary Tola)",
  ],
  9: [
    "अब्जूगंज बाजार (Abjuganj Bazar)",
    "गोला रेलवे समपार (Gola Railway Sampar)",
  ],
  10: ["अब्जूगंज बाजार (Abjuganj Bazar)"],
  11: [
    "कासिमपुर (Kasimpur)",
    "रविदास टोला (Ravidas Tola)",
    "तेली टोला (Teli Tola)",
  ],
  12: [
    "मुस्लिम टोला (Muslim Tola)",
    "दिलगौरी (Dilgauri)",
  ],
  13: [
    "आर्यन रोड (Aryan Road)",
    "बिस्कुट फैक्ट्री क्षेत्र (Biscuit Factory Area)",
    "सगीर चाय दुकान के पास (Near Sagir Chai Dukan)",
  ],
  23: [
    "गंगापुर (Gangapur)",
    "सामुदायिक भवन क्षेत्र (Samudayik Bhawan Area)",
  ],
  26: ["आदर्श लाइब्रेरी क्षेत्र (Adarsh Library Area)"],
};

export const SULTANGANJ_WARDS: SultanganjWardSeed[] = Array.from({ length: 26 }, (_, idx) => {
  const num = idx + 1;
  return {
    number: num,
    name: `Ward ${num}`,
    mohallas: WARD_MOHALLAS[num] || [],
  };
});

export const SULTANGANJ_SERVICE_AREA_SEED = {
  areaId: "area_sultanganj_bhagalpur_bihar",
  state: "Bihar",
  district: "Bhagalpur",
  block: "Sultanganj",
  city: "Sultanganj",
  pincodes: ["813213"],
  wards: SULTANGANJ_WARDS,
  centerLat: 25.2412,
  centerLng: 86.7376,
  radiusKm: 12,
  isActive: true,
  notes: "Sultanganj Nagar Parishad Launch Zone (Wards 1-26)",
};
