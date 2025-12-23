// Format number with commas as user types
export const formatNumberWithCommas = (value: string): string => {
  // Remove all non-numeric characters except decimal point
  const cleanValue = value.replace(/[^\d.]/g, '');
  
  // Split by decimal point
  const parts = cleanValue.split('.');
  
  // Format the integer part with commas
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  
  // Join back with decimal if exists
  return parts.join('.');
};

// Parse formatted number back to numeric string
export const parseFormattedNumber = (value: string): string => {
  return value.replace(/,/g, '');
};

// Get numeric value from formatted string
export const getNumericValue = (value: string): number => {
  const parsed = parseFloat(parseFormattedNumber(value));
  return isNaN(parsed) ? 0 : parsed;
};
