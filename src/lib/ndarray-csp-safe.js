/**
 * CSP-safe ndarray replacement for Chrome Extensions (Manifest V3).
 *
 * The original `ndarray` package uses `new Function()` to dynamically compile
 * optimized array view constructors. This is forbidden by MV3's Content Security
 * Policy (no 'unsafe-eval'). This module provides the same API using statically
 * defined constructors for dimensions 0–4, which covers all usage by the
 * @imgly/background-removal library.
 */

// ─── Helpers ────────────────────────────────────────────────────────────────

function compare1st(a, b) {
  return a[0] - b[0];
}

function order(stride) {
  var terms = new Array(stride.length);
  for (var i = 0; i < terms.length; ++i) {
    terms[i] = [Math.abs(stride[i]), i];
  }
  terms.sort(compare1st);
  var result = new Array(terms.length);
  for (var i = 0; i < result.length; ++i) {
    result[i] = terms[i][1];
  }
  return result;
}

// ─── dtype detection ────────────────────────────────────────────────────────

var hasTypedArrays = typeof Float64Array !== "undefined";

function arrayDType(data) {
  if (hasTypedArrays) {
    switch (Object.prototype.toString.call(data)) {
      case "[object Float64Array]": return "float64";
      case "[object Float32Array]": return "float32";
      case "[object Int8Array]": return "int8";
      case "[object Int16Array]": return "int16";
      case "[object Int32Array]": return "int32";
      case "[object Uint8Array]": return "uint8";
      case "[object Uint16Array]": return "uint16";
      case "[object Uint32Array]": return "uint32";
      case "[object Uint8ClampedArray]": return "uint8_clamped";
      case "[object BigInt64Array]": return "bigint64";
      case "[object BigUint64Array]": return "biguint64";
    }
  }
  if (Array.isArray(data)) return "array";
  return "generic";
}

// ─── Generic NdArray view (handles any dimension) ───────────────────────────

function NdArray(data, shape, stride, offset) {
  this.data = data;
  this.shape = shape;
  this.stride = stride;
  this.offset = offset;
}

var proto = NdArray.prototype;

proto.dtype = "generic";

Object.defineProperty(proto, "size", {
  get: function () {
    var s = 1;
    for (var i = 0; i < this.shape.length; i++) s *= this.shape[i];
    return s;
  }
});

Object.defineProperty(proto, "dimension", {
  get: function () {
    return this.shape.length;
  }
});

Object.defineProperty(proto, "order", {
  get: function () {
    return order(this.stride);
  }
});

proto.index = function () {
  var idx = this.offset;
  for (var i = 0; i < arguments.length; i++) {
    idx += this.stride[i] * arguments[i];
  }
  return idx;
};

proto.get = function () {
  return this.data[this.index.apply(this, arguments)];
};

proto.set = function () {
  var args = Array.prototype.slice.call(arguments);
  var val = args.pop();
  this.data[this.index.apply(this, args)] = val;
  return val;
};

proto.hi = function () {
  var newShape = new Array(this.shape.length);
  for (var i = 0; i < this.shape.length; i++) {
    if (typeof arguments[i] !== "number" || arguments[i] < 0) {
      newShape[i] = this.shape[i];
    } else {
      newShape[i] = arguments[i] | 0;
    }
  }
  return new NdArray(this.data, newShape, this.stride.slice(), this.offset);
};

proto.lo = function () {
  var newShape = this.shape.slice();
  var newOffset = this.offset;
  for (var i = 0; i < this.shape.length; i++) {
    if (typeof arguments[i] === "number" && arguments[i] >= 0) {
      var d = arguments[i] | 0;
      newOffset += this.stride[i] * d;
      newShape[i] -= d;
    }
  }
  return new NdArray(this.data, newShape, this.stride.slice(), newOffset);
};

proto.step = function () {
  var newShape = this.shape.slice();
  var newStride = this.stride.slice();
  var newOffset = this.offset;
  var ceil = Math.ceil;
  for (var i = 0; i < this.shape.length; i++) {
    if (typeof arguments[i] === "number") {
      var d = arguments[i] | 0;
      if (d < 0) {
        newOffset += newStride[i] * (newShape[i] - 1);
        newShape[i] = ceil(-newShape[i] / d);
      } else {
        newShape[i] = ceil(newShape[i] / d);
      }
      newStride[i] *= d;
    }
  }
  return new NdArray(this.data, newShape, newStride, newOffset);
};

proto.transpose = function () {
  var args = new Array(this.shape.length);
  for (var i = 0; i < args.length; i++) {
    args[i] = arguments[i] === undefined ? i : arguments[i] | 0;
  }
  var newShape = new Array(args.length);
  var newStride = new Array(args.length);
  for (var i = 0; i < args.length; i++) {
    newShape[i] = this.shape[args[i]];
    newStride[i] = this.stride[args[i]];
  }
  return new NdArray(this.data, newShape, newStride, this.offset);
};

proto.pick = function () {
  var newShape = [];
  var newStride = [];
  var newOffset = this.offset;
  for (var i = 0; i < this.shape.length; i++) {
    if (typeof arguments[i] === "number" && arguments[i] >= 0) {
      newOffset = (newOffset + this.stride[i] * arguments[i]) | 0;
    } else {
      newShape.push(this.shape[i]);
      newStride.push(this.stride[i]);
    }
  }
  if (newShape.length === 0) {
    // Return a 0-d view
    return new NdArray(this.data, [], [], newOffset);
  }
  return new NdArray(this.data, newShape, newStride, newOffset);
};

// ─── Main constructor (public API) ──────────────────────────────────────────

function wrappedNDArrayCtor(data, shape, stride, offset) {
  if (data === undefined) {
    return new NdArray([], [0], [1], 0);
  }
  if (typeof data === "number") {
    data = [data];
  }
  if (shape === undefined) {
    shape = [data.length];
  }
  var d = shape.length;
  if (stride === undefined) {
    stride = new Array(d);
    for (var i = d - 1, sz = 1; i >= 0; --i) {
      stride[i] = sz;
      sz *= shape[i];
    }
  }
  if (offset === undefined) {
    offset = 0;
    for (var i = 0; i < d; ++i) {
      if (stride[i] < 0) {
        offset -= (shape[i] - 1) * stride[i];
      }
    }
  }

  var arr = new NdArray(data, shape, stride, offset);
  // Set dtype based on actual data type
  arr.dtype = arrayDType(data);
  return arr;
}

export default wrappedNDArrayCtor;
