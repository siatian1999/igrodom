export async function seed(db) {
  const initialized = await db.prepare("SELECT id FROM categories LIMIT 1").first();
  if (initialized) return;
  const categories = [
    ['wood','Развивающие',1], ['soft','Мягкие игрушки',2],
    ['cars','Машинки',3], ['build','Конструкторы',4]
  ];
  const products = [
    ['rainbow','wood','Деревянная радуга','Семь деревянных дуг для сортировки по размеру, постройки башен и сюжетных игр.','2+','rainbow','Хит',1490,24],
    ['bear','soft','Плюшевый мишка Тёма','Мягкий мишка с лавандовым бантиком для игр дома и в дороге. Высота 28 см.','3+','bear','',1290,16],
    ['truck','cars','Самосвал «Бублик»','Игрушечный самосвал с подвижным кузовом. Можно возить кубики и придумывать стройку.','3+','truck','Новинка',990,18],
    ['blocks','build','Конструктор «Город»','Разноцветные кубики, арки и детали для строительства. В наборе 24 детали.','3+','blocks','',2190,12]
  ];
  await db.batch([
    ...categories.map(row => db.prepare('INSERT OR IGNORE INTO categories VALUES (?,?,?)').bind(...row)),
    ...products.map(row => db.prepare('INSERT OR IGNORE INTO products (id,category,name,description,age,image,label,price,stock) VALUES (?,?,?,?,?,?,?,?,?)').bind(...row))
  ]);
}
