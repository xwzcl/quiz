// Quizzy — savollar bazasi (barcha savollar o'zbek tilida)
window.QUIZ_DATA = [
  {
    id: 'umumiy',
    name: 'Umumiy bilim',
    desc: 'Har kuni kerak bo‘ladigan bilimlar',
    icon: 'sphere',
    questions: [
      { q: 'Insonda nechta sut tishi bo‘ladi?', a: ['20', '24', '28', '32'], c: 0 },
      { q: 'Quyosh tizimidagi eng katta sayyora qaysi?', a: ['Saturn', 'Yupiter', 'Neptun', 'Yer'], c: 1 },
      { q: 'Suvning kimyoviy formulasi qanday?', a: ['CO₂', 'O₂', 'H₂O', 'NaCl'], c: 2 },
      { q: 'Shaxmat taxtasida nechta katak bor?', a: ['48', '56', '64', '72'], c: 2 },
      { q: 'Yer yuzidagi eng katta okean qaysi?', a: ['Atlantika', 'Hind okeani', 'Tinch okeani', 'Shimoliy Muz okeani'], c: 2 },
      { q: 'Inson yuragi nechta bo‘lmadan (kameradan) iborat?', a: ['2', '3', '4', '5'], c: 2 },
      { q: 'Kamalakda nechta rang ajratiladi?', a: ['5', '6', '7', '9'], c: 2 },
      { q: 'Bir yilda taxminan nechta hafta bor?', a: ['48', '50', '52', '56'], c: 2 },
      { q: 'Yorug‘lik tezligi vakuumda taxminan qancha?', a: ['30 000 km/s', '300 000 km/s', '3 000 km/s', '3 000 000 km/s'], c: 1 },
      { q: '«O‘tkan kunlar» romani muallifi kim?', a: ['Abdulla Qodiriy', 'Cho‘lpon', 'Oybek', 'G‘afur G‘ulom'], c: 0 }
    ]
  },
  {
    id: 'tarix',
    name: 'Tarix',
    desc: 'O‘tmish voqealari va shaxslar',
    icon: 'box',
    questions: [
      { q: 'O‘zbekiston mustaqilligi qaysi yilda e’lon qilindi?', a: ['1989', '1990', '1991', '1992'], c: 2 },
      { q: 'Amir Temur davlatining poytaxti qaysi shahar edi?', a: ['Buxoro', 'Samarqand', 'Xiva', 'Shahrisabz'], c: 1 },
      { q: 'Ikkinchi jahon urushi qaysi yilda tugadi?', a: ['1943', '1944', '1945', '1946'], c: 2 },
      { q: 'Kosmosga uchgan birinchi inson kim?', a: ['Neyl Armstrong', 'Yuriy Gagarin', 'German Titov', 'Valentina Tereshkova'], c: 1 },
      { q: 'Mirzo Ulug‘bek Samarqandda qanday ilmiy inshoot qurdirgan?', a: ['Rasadxona', 'Kutubxona', 'Zarbxona', 'Karvonsaroy'], c: 0 },
      { q: 'Berlin devori qaysi yilda qulagan?', a: ['1987', '1989', '1991', '1993'], c: 1 },
      { q: 'AQShning birinchi prezidenti kim bo‘lgan?', a: ['Tomas Jefferson', 'Jorj Vashington', 'Abraham Linkoln', 'Jon Adams'], c: 1 },
      { q: 'Bobur Hindistonda qaysi sulolaga asos solgan?', a: ['Safaviylar', 'Boburiylar', 'Shayboniylar', 'Somoniylar'], c: 1 },
      { q: 'Buyuk fransuz inqilobi qaysi yilda boshlangan?', a: ['1776', '1789', '1804', '1812'], c: 1 },
      { q: 'Ibn Sino qaysi sohada mashhur bo‘lgan?', a: ['Tibbiyot', 'Astronomiya', 'Geografiya', 'Me’morchilik'], c: 0 }
    ]
  },
  {
    id: 'geografiya',
    name: 'Geografiya',
    desc: 'Davlatlar, shaharlar, tabiat',
    icon: 'torus',
    questions: [
      { q: 'O‘zbekiston poytaxti qaysi shahar?', a: ['Samarqand', 'Toshkent', 'Namangan', 'Buxoro'], c: 1 },
      { q: 'Dunyodagi eng baland tog‘ cho‘qqisi qaysi?', a: ['K2', 'Everest', 'Kilimanjaro', 'Elbrus'], c: 1 },
      { q: 'Afrikadagi eng uzun daryo qaysi?', a: ['Kongo', 'Zambezi', 'Nil', 'Niger'], c: 2 },
      { q: 'O‘zbekiston nechta davlat bilan chegaradosh?', a: ['3', '4', '5', '6'], c: 2 },
      { q: 'Yaponiya poytaxti qaysi shahar?', a: ['Osaka', 'Kioto', 'Tokio', 'Nagoya'], c: 2 },
      { q: 'Sahroi Kabir qaysi qit’ada joylashgan?', a: ['Osiyo', 'Afrika', 'Avstraliya', 'Janubiy Amerika'], c: 1 },
      { q: 'Maydoni bo‘yicha dunyodagi eng kichik davlat qaysi?', a: ['Monako', 'Vatikan', 'San-Marino', 'Malta'], c: 1 },
      { q: 'Amudaryo va Sirdaryo tarixan qaysi dengizga quyilgan?', a: ['Kaspiy dengizi', 'Orol dengizi', 'Qora dengiz', 'Boltiq dengizi'], c: 1 },
      { q: 'Avstraliyaning poytaxti qaysi shahar?', a: ['Sidney', 'Melburn', 'Kanberra', 'Pert'], c: 2 },
      { q: 'Yer sharining taxminan qancha qismi suv bilan qoplangan?', a: ['51%', '61%', '71%', '81%'], c: 2 }
    ]
  },
  {
    id: 'fan',
    name: 'Fan va texnika',
    desc: 'Fizika, kimyo, texnologiya',
    icon: 'octa',
    questions: [
      { q: 'Kimyoda «O» belgisi qaysi elementni bildiradi?', a: ['Oltin', 'Kislorod', 'Osmiy', 'Vodorod'], c: 1 },
      { q: 'Yerning tabiiy yo‘ldoshi nima deb ataladi?', a: ['Oy', 'Mars', 'Fobos', 'Venera'], c: 0 },
      { q: 'Inson tanasidagi eng katta organ qaysi?', a: ['Jigar', 'O‘pka', 'Teri', 'Miya'], c: 2 },
      { q: 'DNK molekulasi qanday shaklga ega?', a: ['Qo‘sh spiral', 'Halqa', 'Uchburchak', 'Kub'], c: 0 },
      { q: 'Elektr tokining kuchi qaysi birlikda o‘lchanadi?', a: ['Volt', 'Vatt', 'Amper', 'Om'], c: 2 },
      { q: 'Normal sharoitda suv necha darajada qaynaydi?', a: ['90 °C', '100 °C', '110 °C', '120 °C'], c: 1 },
      { q: 'Nisbiylik nazariyasini kim yaratgan?', a: ['Isaak Nyuton', 'Nikola Tesla', 'Albert Eynshteyn', 'Nils Bor'], c: 2 },
      { q: 'HTML asosan nima uchun ishlatiladi?', a: ['Veb-sahifa tuzish', 'Rasm tahrirlash', 'Ma’lumot shifrlash', 'Video montaj'], c: 0 },
      { q: 'Eng yengil kimyoviy element qaysi?', a: ['Geliy', 'Vodorod', 'Azot', 'Litiy'], c: 1 },
      { q: 'Tovush havoda taxminan qanday tezlikda tarqaladi?', a: ['143 m/s', '243 m/s', '343 m/s', '743 m/s'], c: 2 }
    ]
  },
  {
    id: 'sport',
    name: 'Sport',
    desc: 'Musobaqalar, qoidalar, rekordlar',
    icon: 'dodeca',
    questions: [
      { q: 'Futbol jamoasida maydonda nechta o‘yinchi bo‘ladi?', a: ['9', '10', '11', '12'], c: 2 },
      { q: 'Yozgi Olimpiada o‘yinlari har necha yilda o‘tkaziladi?', a: ['2', '3', '4', '5'], c: 2 },
      { q: '2018-yilgi futbol bo‘yicha jahon chempionati qaysi davlatda bo‘lib o‘tdi?', a: ['Braziliya', 'Rossiya', 'Qatar', 'Germaniya'], c: 1 },
      { q: '2018-yilgi jahon chempionatida qaysi terma jamoa g‘olib bo‘ldi?', a: ['Xorvatiya', 'Fransiya', 'Braziliya', 'Angliya'], c: 1 },
      { q: 'Basketbol jamoasida maydonda nechta o‘yinchi bo‘ladi?', a: ['4', '5', '6', '7'], c: 1 },
      { q: 'Uimbldon tennis turniri qaysi davlatda o‘tkaziladi?', a: ['AQSh', 'Fransiya', 'Avstraliya', 'Buyuk Britaniya'], c: 3 },
      { q: 'Klassik marafon masofasi qancha?', a: ['21,1 km', '30 km', '42,195 km', '50 km'], c: 2 },
      { q: 'Sumo kurashi qaysi davlatning milliy sport turi?', a: ['Xitoy', 'Yaponiya', 'Koreya', 'Mongoliya'], c: 1 },
      { q: 'Voleybolda bir jamoadan maydonda nechta o‘yinchi bo‘ladi?', a: ['5', '6', '7', '8'], c: 1 },
      { q: '«Formula 1» qanday sport turi?', a: ['Avtopoyga', 'Velosport', 'Yelkanli sport', 'Motokross'], c: 0 }
    ]
  },
  {
    id: 'kino',
    name: 'Kino va musiqa',
    desc: 'Filmlar, guruhlar, ijodkorlar',
    icon: 'cone',
    questions: [
      { q: '«Titanik» filmining rejissyori kim?', a: ['Stiven Spilberg', 'Jeyms Kemeron', 'Kristofer Nolan', 'Martin Skorseze'], c: 1 },
      { q: '«Oskar» mukofoti qaysi davlatda topshiriladi?', a: ['Buyuk Britaniya', 'Fransiya', 'AQSh', 'Italiya'], c: 2 },
      { q: 'Standart royalda nechta klavish bo‘ladi?', a: ['66', '76', '88', '96'], c: 2 },
      { q: 'Klassik akustik gitarada odatda nechta tor bor?', a: ['4', '5', '6', '7'], c: 2 },
      { q: '«Bohemian Rhapsody» qo‘shig‘i qaysi guruhga tegishli?', a: ['The Beatles', 'Queen', 'Pink Floyd', 'Led Zeppelin'], c: 1 },
      { q: 'Lyudvig van Betxoven kim bo‘lgan?', a: ['Rassom', 'Kompozitor', 'Yozuvchi', 'Me’mor'], c: 1 },
      { q: '«Bollivud» qaysi davlatning kinosanoati?', a: ['Pokiston', 'Hindiston', 'Iron', 'Turkiya'], c: 1 },
      { q: 'Maykl Jekson qanday laqab bilan mashhur?', a: ['Rok qiroli', 'Pop qiroli', 'Jaz qiroli', 'Blyuz qiroli'], c: 1 },
      { q: 'Skripkada nechta tor bor?', a: ['3', '4', '5', '6'], c: 1 },
      { q: 'The Beatles guruhi qaysi shaharda tashkil topgan?', a: ['London', 'Liverpul', 'Manchester', 'Dublin'], c: 1 }
    ]
  }
];
