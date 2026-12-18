const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const MONTHS = MON;

export const inr = (n) => {
  const v = Number(n || 0);
  const a = Math.round(Math.abs(v) * 100) / 100;
  // whole rupees as ₹1,250; otherwise always two decimals (₹75,860.10, not ₹75,860.1)
  return (v < -0.004 ? '−' : '') + '₹' + a.toLocaleString('en-IN', a % 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
};
export const dstr = (t) => { const d = new Date(t); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
export const tstr = (t) => { const d = new Date(t); const h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
export const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };
export const ago = (t) => {
  const days = Math.round((startOfDay() - startOfDay(t)) / 864e5);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
};
export const localDate = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const waNumber = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.length === 10) d = '91' + d; return d; };
export const waLink = (phone, text) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;
export const fill = (t, v) => String(t).replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m));

export const GST_RATES = [0, 5, 18, 40, 3, 1.5, 0.25];
export const STORE_TYPES = ['Grocery','Clothing','Pharmacy','Electronics','Salon','Restaurant','Tailor','Laundry','Repair shop','Jeweller','Optician','Bakery','Hardware','Other'];

// Starter products per shop type, at post-September-2025 GST rates.
// Shops should check each rate for their own items.
export const STARTER_PRODUCTS = {
  Grocery: [['Rice 5 kg',350,5],['Toor dal 1 kg',160,5],['Sunflower oil 1 L',155,5],['Sugar 1 kg',48,5],['Tea 250 g',140,5],['Biscuits',30,5],['Milk 1 L',66,0],['Soap',45,5]],
  Clothing: [['T-shirt',499,5],['Jeans',1299,5],['Kurta',899,5],['Saree',1999,5]],
  Pharmacy: [['Paracetamol strip',30,5],['ORS sachet',22,5],['Bandage roll',60,5],['Hand sanitiser',90,18]],
  Electronics: [['Phone charger',499,18],['Earphones',799,18],['USB cable',199,18],['Power bank',1299,18]],
  Salon: [['Haircut',250,5],['Facial',800,5],['Hair spa',1200,5]],
  Restaurant: [['Thali',180,5],['Masala dosa',90,5],['Tea',20,5]],
  Tailor: [['Shirt stitching',450,5],['Pant stitching',550,5],['Alteration',120,5]],
  Laundry: [['Wash and iron (per kg)',90,18],['Dry clean shirt',120,18],['Dry clean saree',250,18]],
  'Repair shop': [['Screen replacement',2500,18],['Battery replacement',1200,18],['Service charge',300,18]],
  Optician: [['Eye test',200,0],['Frame',1500,5],['Single vision lenses',1200,5]],
  Bakery: [['Cake 1 kg',650,5],['Bread',45,0],['Cookies 250 g',140,5]],
  Hardware: [['Cement bag',420,18],['PVC pipe 1 inch',180,18],['Paint 1 L',380,18]],
};
