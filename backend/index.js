import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { db } from './db/database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const JWT_SECRET = process.env.JWT_SECRET || 'luxury_sweets_studio_secret_2026';

// ==========================================
// 1. INPUT VALIDATION HELPER & SCHEMAS
// ==========================================
function validateBody(schema) {
  return (req, res, next) => {
    const errors = {};
    const body = req.body || {};

    for (const [key, rules] of Object.entries(schema)) {
      const val = body[key];

      if (rules.required && (val === undefined || val === null || val === '')) {
        errors[key] = `حقل ${rules.label || key} مطلوب`;
        continue;
      }

      if (val !== undefined && val !== null && val !== '') {
        if (rules.type === 'number' && typeof val !== 'number') {
          const num = Number(val);
          if (isNaN(num)) {
            errors[key] = `حقل ${rules.label || key} يجب أن يكون رقماً`;
            continue;
          } else {
            req.body[key] = num;
          }
        }

        if (rules.minLength && String(val).length < rules.minLength) {
          errors[key] = `حقل ${rules.label || key} يجب ألا يقل عن ${rules.minLength} حروف`;
        }

        if (rules.maxLength && String(val).length > rules.maxLength) {
          errors[key] = `حقل ${rules.label || key} يجب ألا يزيد عن ${rules.maxLength} حروف`;
        }

        if (rules.validate && typeof rules.validate === 'function') {
          const errMsg = rules.validate(val);
          if (errMsg) {
            errors[key] = errMsg;
          }
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      const err = new Error('بيانات الإدخال غير صالحة');
      err.status = 400;
      err.errors = errors;
      return next(err);
    }

    next();
  };
}

const registerSchema = {
  username: { required: true, minLength: 3, maxLength: 20, label: 'اسم المستخدم' },
  name: { required: true, minLength: 2, label: 'الاسم الكامل' },
  password: { required: true, minLength: 6, label: 'كلمة المرور' },
  confirmPassword: { required: true, label: 'تأكيد كلمة المرور' }
};

const loginSchema = {
  username: { required: true, label: 'اسم المستخدم' },
  password: { required: true, label: 'كلمة المرور' }
};

const productSchema = {
  name: { required: true, minLength: 2, label: 'اسم المنتج' },
  category: { required: true, label: 'الفئة' },
  price: { required: true, type: 'number', label: 'السعر' },
  description: { required: true, minLength: 10, label: 'الوصف' },
  ingredients: { required: true, label: 'المكونات' },
  image: { required: true, label: 'رابط الصورة' }
};

const orderSchema = {
  customerName: { required: true, minLength: 2, label: 'اسم العميل' },
  customerPhone: { required: true, minLength: 7, label: 'رقم الهاتف' },
  deliveryAddress: { required: true, minLength: 5, label: 'عنوان التوصيل' },
  items: {
    required: true,
    label: 'المنتجات المطلوبة',
    validate: (val) => {
      if (!Array.isArray(val) || val.length === 0) {
        return 'يجب إضافة منتج واحد على الأقل للطلب';
      }
      return null;
    }
  }
};

// ==========================================
// 2. AUTHENTICATION & AUTHORIZATION MIDDLEWARE
// ==========================================
async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      const err = new Error('الرجاء تسجيل الدخول للوصول إلى هذا المورد');
      err.status = 401;
      return next(err);
    }

    const token = authHeader.split(' ')[1];
    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (e) {
      const err = new Error('جلسة العمل غير صالحة أو منتهية الصلاحية، يرجى تسجيل الدخول مجدداً');
      err.status = 401;
      return next(err);
    }

    const user = await db.findOne('users', u => u.id === decoded.userId);
    if (!user) {
      const err = new Error('المستخدم لم يعد موجوداً في النظام');
      err.status = 401;
      return next(err);
    }

    const { password, ...safeUser } = user;
    req.user = safeUser;
    next();
  } catch (err) {
    next(err);
  }
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      const err = new Error('ليس لديك الصلاحيات الكافية للوصول إلى هذه العملية');
      err.status = 403;
      return next(err);
    }
    next();
  };
}

const optionalAuthenticate = async (req, res, next) => {
  if (req.headers.authorization) {
    return authenticate(req, res, next);
  }
  next();
};

// ==========================================
// 3. ADMIN SEEDER
// ==========================================
async function seedAdminUser() {
  const adminExists = await db.findOne('users', u => u.role === 'admin');
  if (!adminExists) {
    const hashedPassword = await bcrypt.hash('admin123', 10);
    await db.insert('users', {
      id: 'admin-id',
      username: 'admin',
      password: hashedPassword,
      role: 'admin',
      name: 'مدير النظام',
      phone: '01000000000',
      address: 'المكتب الرئيسي - شارع الجمهورية'
    });
    console.log('-------------------------------------------');
    console.log('Seeded default administrator account:');
    console.log('Username: admin');
    console.log('Password: admin123');
    console.log('-------------------------------------------');
  }
}

// ==========================================
// 4. MULTER STATIC IMAGE UPLOAD SETUP
// ==========================================
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.resolve('./data/uploads'));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, 'prod-' + uniqueSuffix + ext);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }
});

// ==========================================
// 5. SERVER CREATION & ROUTING
// ==========================================
async function startServer() {
  const app = express();

  const uploadDir = path.resolve('./data/uploads');
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  app.use(express.json());
  app.use('/uploads', express.static(uploadDir));

  await db.init();
  await seedAdminUser();

  // ------------------------------------------
  // A. AUTH ENDPOINTS
  // ------------------------------------------
  app.post('/api/auth/register', validateBody(registerSchema), async (req, res, next) => {
    try {
      const { username, password, confirmPassword, name } = req.body;
      if (password !== confirmPassword) {
        const err = new Error('كلمة المرور وتأكيدها غير متطابقين');
        err.status = 400;
        return next(err);
      }
      const existingUser = await db.findOne('users', u => u.username.toLowerCase() === username.toLowerCase());
      if (existingUser) {
        const err = new Error('اسم المستخدم هذا مسجل بالفعل');
        err.status = 400;
        return next(err);
      }
      const hashedPassword = await bcrypt.hash(password, 10);
      const newUser = await db.insert('users', {
        id: 'u-' + Math.random().toString(36).substr(2, 9),
        username,
        password: hashedPassword,
        role: 'customer',
        name,
        phone: '',
        address: ''
      });
      const token = jwt.sign({ userId: newUser.id, role: newUser.role }, JWT_SECRET, { expiresIn: '7d' });
      res.status(201).json({
        success: true,
        message: 'تم تسجيل الحساب بنجاح',
        token,
        user: {
          id: newUser.id,
          username: newUser.username,
          role: newUser.role,
          name: newUser.name,
          phone: newUser.phone,
          address: newUser.address
        }
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', validateBody(loginSchema), async (req, res, next) => {
    try {
      const { username, password } = req.body;
      const user = await db.findOne('users', u => u.username.toLowerCase() === username.toLowerCase());
      if (!user) {
        const err = new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
        err.status = 401;
        return next(err);
      }
      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        const err = new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
        err.status = 401;
        return next(err);
      }
      const token = jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
      res.json({
        success: true,
        message: 'تم تسجيل الدخول بنجاح',
        token,
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
          name: user.name,
          phone: user.phone,
          address: user.address
        }
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/profile', authenticate, async (req, res, next) => {
    try {
      res.json({ success: true, user: req.user });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/auth/profile', authenticate, async (req, res, next) => {
    try {
      const { name, phone, address } = req.body;
      if (!name || name.trim().length < 2) {
        const err = new Error('الاسم الكامل يجب أن يكون حرفين على الأقل');
        err.status = 400;
        return next(err);
      }
      const updatedUser = await db.update('users', u => u.id === req.user.id, {
        name: name.trim(),
        phone: phone !== undefined ? phone.trim() : req.user.phone,
        address: address !== undefined ? address.trim() : req.user.address
      });
      res.json({
        success: true,
        message: 'تم تحديث البيانات بنجاح',
        user: {
          id: updatedUser.id,
          username: updatedUser.username,
          role: updatedUser.role,
          name: updatedUser.name,
          phone: updatedUser.phone,
          address: updatedUser.address
        }
      });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------
  // B. PRODUCT ENDPOINTS
  // ------------------------------------------
  app.get('/api/products', async (req, res, next) => {
    try {
      const { category, search } = req.query;
      const products = await db.findMany('products', (product) => {
        let matches = true;
        if (category && category !== 'الكل') {
          matches = matches && product.category === category;
        }
        if (search) {
          const query = search.toLowerCase();
          matches = matches && (
            product.name.toLowerCase().includes(query) ||
            product.description.toLowerCase().includes(query) ||
            product.ingredients.toLowerCase().includes(query)
          );
        }
        return matches;
      });
      res.json({ success: true, count: products.length, products });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/products/:id', async (req, res, next) => {
    try {
      const { id } = req.params;
      const product = await db.findOne('products', p => p.id === id);
      if (!product) {
        const err = new Error('المنتج المطلوب غير موجود');
        err.status = 404;
        return next(err);
      }
      res.json({ success: true, product });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/products/upload', authenticate, authorize('admin'), upload.single('image'), (req, res) => {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'لم يتم تحديد ملف صورة للرفع' });
    }
    const imageUrl = `/uploads/${req.file.filename}`;
    res.json({
      success: true,
      message: 'تم رفع الصورة وحفظها بنجاح',
      imageUrl
    });
  });

  app.post('/api/products', authenticate, authorize('admin'), validateBody(productSchema), async (req, res, next) => {
    try {
      const { name, category, price, description, ingredients, image } = req.body;
      const newProduct = await db.insert('products', {
        id: 'p-' + Math.random().toString(36).substr(2, 9),
        name,
        category,
        price: Number(price),
        description,
        ingredients,
        image
      });
      res.status(201).json({ success: true, message: 'تم إضافة المنتج الجديد بنجاح', product: newProduct });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/products/:id', authenticate, authorize('admin'), validateBody(productSchema), async (req, res, next) => {
    try {
      const { id } = req.params;
      const { name, category, price, description, ingredients, image } = req.body;
      const updatedProduct = await db.update('products', p => p.id === id, {
        name,
        category,
        price: Number(price),
        description,
        ingredients,
        image
      });
      if (!updatedProduct) {
        const err = new Error('لم يتم العثور على المنتج لتحديثه');
        err.status = 404;
        return next(err);
      }
      res.json({ success: true, message: 'تم تحديث بيانات المنتج بنجاح', product: updatedProduct });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/products/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
      const { id } = req.params;
      const deleted = await db.delete('products', p => p.id === id);
      if (!deleted) {
        const err = new Error('لم يتم العثور على المنتج لحذفه');
        err.status = 404;
        return next(err);
      }
      res.json({ success: true, message: 'تم حذف المنتج بنجاح' });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------
  // C. ORDER ENDPOINTS
  // ------------------------------------------
  app.post('/api/orders', optionalAuthenticate, validateBody(orderSchema), async (req, res, next) => {
    try {
      const { customerName, customerPhone, deliveryAddress, specialNote, items } = req.body;
      const userId = req.user ? req.user.id : null;
      let subtotal = 0;
      const validatedItems = [];

      for (const item of items) {
        const product = await db.findOne('products', p => p.id === item.productId);
        if (!product) {
          const err = new Error(`المنتج ذو الرمز ${item.productId} غير موجود في المتجر`);
          err.status = 404;
          return next(err);
        }
        const quantity = Math.max(1, parseInt(item.quantity) || 1);
        const itemCost = product.price * quantity;
        subtotal += itemCost;

        validatedItems.push({
          productId: product.id,
          name: product.name,
          price: product.price,
          quantity,
          image: product.image
        });
      }

      const deliveryFee = 20;
      const total = subtotal + deliveryFee;
      const randomSuffix = Math.floor(100000 + Math.random() * 900000);
      const orderId = `AND-${randomSuffix}`;

      const newOrder = await db.insert('orders', {
        id: orderId,
        userId,
        customerName,
        customerPhone,
        deliveryAddress,
        specialNote: specialNote || '',
        items: validatedItems,
        subtotal,
        deliveryFee,
        total,
        status: 'pending'
      });

      res.status(201).json({
        success: true,
        message: 'تم تسجيل طلبك بنجاح وسنتواصل معك قريباً لتأكيده!',
        order: newOrder
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders', authenticate, async (req, res, next) => {
    try {
      const orders = await db.findMany('orders', o => o.userId === req.user.id);
      orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      res.json({ success: true, count: orders.length, orders });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/orders/:id/cancel', authenticate, async (req, res, next) => {
    try {
      const { id } = req.params;
      const order = await db.findOne('orders', o => o.id === id);
      if (!order) {
        const err = new Error('الطلب غير موجود');
        err.status = 404;
        return next(err);
      }
      if (order.userId !== req.user.id) {
        const err = new Error('غير مصرح لك بإلغاء هذا الطلب');
        err.status = 403;
        return next(err);
      }
      if (order.status === 'delivered') {
        const err = new Error('عذراً، لا يمكن إلغاء الطلب بعد أن تم توصيله');
        err.status = 400;
        return next(err);
      }
      if (order.status === 'cancelled') {
        const err = new Error('الطلب ملغي بالفعل');
        err.status = 400;
        return next(err);
      }
      const updatedOrder = await db.update('orders', o => o.id === id, { status: 'cancelled' });
      res.json({ success: true, message: 'تم إلغاء الطلب بنجاح', order: updatedOrder });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders/all', authenticate, authorize('admin'), async (req, res, next) => {
    try {
      const orders = await db.findMany('orders');
      orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      res.json({ success: true, count: orders.length, orders });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/orders/:id/status', authenticate, authorize('admin'), async (req, res, next) => {
    try {
      const { id } = req.params;
      const { status } = req.body;
      const allowedStatuses = ['pending', 'preparing', 'delivered', 'cancelled'];
      if (!allowedStatuses.includes(status)) {
        const err = new Error('حالة الطلب غير صالحة');
        err.status = 400;
        return next(err);
      }
      const updatedOrder = await db.update('orders', o => o.id === id, { status });
      if (!updatedOrder) {
        const err = new Error('الطلب المحدد غير موجود');
        err.status = 404;
        return next(err);
      }
      res.json({ success: true, message: 'تم تحديث حالة الطلب بنجاح', order: updatedOrder });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/orders/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
      const { id } = req.params;
      const deleted = await db.delete('orders', o => o.id === id);
      if (!deleted) {
        const err = new Error('الطلب المحدد غير موجود');
        err.status = 404;
        return next(err);
      }
      res.json({ success: true, message: 'تم حذف الطلب بنجاح' });
    } catch (err) {
      next(err);
    }
  });

  // Serve static files in production mode
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, '../dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    app.get('/', (req, res) => {
      res.json({
        success: true,
        message: 'Luxury Sweets Studio Backend API (Development Mode)',
        endpoints: ['/api/auth', '/api/products', '/api/orders']
      });
    });
  }

  // CENTRAL ERROR HANDLER
  app.use((err, req, res, next) => {
    console.error('API Error:', err);
    const status = err.status || 500;
    const message = err.message || 'حدث خطأ غير متوقع في الخادم الداخلي';
    res.status(status).json({
      success: false,
      message,
      errors: err.errors,
      stack: process.env.NODE_ENV === 'production' ? undefined : err.stack
    });
  });

  const PORT = process.env.NODE_ENV === 'production' ? 3000 : 5000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`===========================================`);
    console.log(`Luxury Sweets Studio Server running on:`);
    console.log(`http://0.0.0.0:${PORT} (${process.env.NODE_ENV || 'development'} mode)`);
    console.log(`===========================================`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});
