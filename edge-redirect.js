'use strict';
// The CloudFront function in front of each web app: whatever address a visitor used, they end up on the one
// real address. It catches www., and the *.cloudfront.net addresses the apps had before the domain, which older
// links and invitations still point to. The API only answers the real addresses, so without this an old link
// would open an app that cannot load anything.
//
// It runs in CloudFront's own small JavaScript runtime, not in Node: no require, no modules. Neither app uses
// query strings, so they are dropped.
const redirectTo = (host) => `function handler(event) {
  var request = event.request;
  if (request.headers.host && request.headers.host.value === '${host}') return request;
  return {
    statusCode: 301,
    statusDescription: 'Moved Permanently',
    headers: { location: { value: 'https://${host}' + request.uri } }
  };
}
`;

module.exports = { redirectTo };
