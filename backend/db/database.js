import fs from 'fs/promises';
import path from 'path';

const DB_DIR = path.resolve('./data');
const DB_FILE = path.join(DB_DIR, 'db.json');

// Initialize base structure if database doesn't exist
const INITIAL_DATA = {
  users: [],
  products: [
    {
      id: "p1",
      name: "صندوق شوكولاتة",
      category: "شوكولاتة",
      price: 180,
      description: "شوكولاتة بسيطة ومناسبة للبيت أو كهدية صغيرة.",
      ingredients: "شوكولاتة، كراميل، فانيليا، مكسرات.",
      image: "https://images.unsplash.com/photo-1548907040-4d42b3228b3a?auto=format&fit=crop&q=80&w=800",
      createdAt: new Date().toISOString()
    },
    {
      id: "p2",
      name: "ماكرون بسيط",
      category: "ماكرون فرنسي",
      price: 220,
      description: "ماكرون لطيف ومناسب للضيافة أو أي وقت.",
      ingredients: "دقيق اللوز، بياض البيض، سكر، شوكولاتة، فانيليا.",
      image: "https://images.unsplash.com/photo-1569864358642-9d1684040f43?auto=format&fit=crop&q=80&w=800",
      createdAt: new Date().toISOString()
    },
    {
      id: "p3",
      name: "تارت بالفستق",
      category: "تارت",
      price: 45,
      description: "تارت سهل ومناسب للغداء أو القهوة.",
      ingredients: "زبدة، فستق، كريمة، ليمون.",
      image: "https://images.unsplash.com/photo-1519869325930-281384150729?auto=format&fit=crop&q=80&w=800",
      createdAt: new Date().toISOString()
    },
    {
      id: "p4",
      name: "ترافل بالشوكولاتة",
      category: "شوكولاتة",
      price: 140,
      description: "ترافل بالشوكولاتة والملح بشكل بسيط ومقبول.",
      ingredients: "شوكولاتة، كريمة، زبدة، ملح.",
      image: "https://images.unsplash.com/photo-1511381939415-e44015466834?auto=format&fit=crop&q=80&w=800",
      createdAt: new Date().toISOString()
    },
    {
      id: "p5",
      name: "شوكولاتة بالكراميل",
      category: "شوكولاتة",
      price: 95,
      description: "شوكولاتة بالكراميل ومناسبة للبيت أو هدية صغيرة.",
      ingredients: "شوكولاتة، كراميل، بيكان، كريمة.",
      image: "https://images.unsplash.com/photo-1581798459219-318e76aecc7b?auto=format&fit=crop&q=80&w=800",
      createdAt: new Date().toISOString()
    },
    {
      id: "p6",
      name: "ماكرون بالقهوة",
      category: "ماكرون فرنسي",
      price: 110,
      description: "ماكرون بالشوكولاتة والقهوة بشكل بسيط ومشبع.",
      ingredients: "دقيق اللوز، كاكاو، شوكولاتة، قهوة.",
      image: "https://images.unsplash.com/photo-1558961363-fa8fdf82db35?auto=format&fit=crop&q=80&w=800",
      createdAt: new Date().toISOString()
    },
    {
      id: "p7",
      name: "تارت بالتوت والليمون",
      category: "تارت",
      price: 42,
      description: "تارت مع طعم ليمون وتوت مناسب للغداء أو القهوة.",
      ingredients: "ليمون، توت، بيض، زبدة.",
      image: "https://images.unsplash.com/photo-1601004890684-d8cbf643f5f2?auto=format&fit=crop&q=80&w=800",
      createdAt: new Date().toISOString()
    },
    {
      id: "p8",
      name: "بقلاوة بالمسك",
      category: "حلويات شرقية",
      price: 160,
      description: "بقلاوة بنكهة لطيفة ومناسبة للعائلة أو الضيوف.",
      ingredients: "فيلو، سمن، فستق، ماء ورد.",
      image: "https://images.unsplash.com/photo-1519676867240-f03562e64548?auto=format&fit=crop&q=80&w=800",
      createdAt: new Date().toISOString()
    }
  ],
  orders: []
};

class Database {
  constructor() {
    this.writeQueue = Promise.resolve();
  }

  async init() {
    try {
      await fs.mkdir(DB_DIR, { recursive: true });
      try {
        await fs.access(DB_FILE);
      } catch {
        // File doesn't exist, create it with initial seed data
        await fs.writeFile(DB_FILE, JSON.stringify(INITIAL_DATA, null, 2), 'utf-8');
      }
    } catch (err) {
      console.error('Database initialization failed:', err);
    }
  }

  async read() {
    try {
      await this.init();
      const content = await fs.readFile(DB_FILE, 'utf-8');
      return JSON.parse(content);
    } catch (err) {
      console.error('Database read failed:', err);
      return INITIAL_DATA;
    }
  }

  async write(data) {
    // Queue writes to prevent race conditions and concurrent corruption
    this.writeQueue = this.writeQueue.then(async () => {
      try {
        await this.init();
        // Write to temporary file first, then rename atomically
        const tempFile = `${DB_FILE}.tmp`;
        await fs.writeFile(tempFile, JSON.stringify(data, null, 2), 'utf-8');
        await fs.rename(tempFile, DB_FILE);
      } catch (err) {
        console.error('Database write failed:', err);
        throw err;
      }
    });
    return this.writeQueue;
  }

  // Helper CRUD methods for tables
  async findMany(table, queryFn = () => true) {
    const data = await this.read();
    const records = data[table] || [];
    return records.filter(queryFn);
  }

  async findOne(table, queryFn) {
    const data = await this.read();
    const records = data[table] || [];
    return records.find(queryFn) || null;
  }

  async insert(table, record) {
    const data = await this.read();
    if (!data[table]) data[table] = [];
    
    const newRecord = {
      ...record,
      createdAt: new Date().toISOString()
    };
    
    data[table].push(newRecord);
    await this.write(data);
    return newRecord;
  }

  async update(table, queryFn, updateFields) {
    const data = await this.read();
    const records = data[table] || [];
    const index = records.findIndex(queryFn);
    
    if (index === -1) return null;
    
    records[index] = {
      ...records[index],
      ...updateFields,
      updatedAt: new Date().toISOString()
    };
    
    await this.write(data);
    return records[index];
  }

  async delete(table, queryFn) {
    const data = await this.read();
    const records = data[table] || [];
    const index = records.findIndex(queryFn);
    
    if (index === -1) return false;
    
    records.splice(index, 1);
    await this.write(data);
    return true;
  }
}

export const db = new Database();
