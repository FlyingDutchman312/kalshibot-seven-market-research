'use strict';
function rotatingAssets(assets,cycle){if(!assets.length)return [];const offset=cycle%assets.length;return assets.slice(offset).concat(assets.slice(0,offset));}
module.exports={rotatingAssets};
